import {fail} from "../framework/storage.mjs";
import {languages} from "../framework/i18n.mjs";

const code = "DEMO100";
const grant = 10000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function currency(input) {
  const iso = input?.currency ?? "EUR";
  if (iso !== "EUR" && iso !== "USD") fail("field.currency",400);
  return iso;
}

export async function claimDemoVoucher(db, account, input) {
  if (!account) fail("login",401);
  const iso = currency(input);
  await db.prepare("INSERT OR IGNORE INTO shop_demo_vouchers(account,currency,remaining) VALUES(?,?,?)")
    .bind(account,iso,grant).run();
  const row = await db.prepare("SELECT remaining FROM shop_demo_vouchers WHERE account=? AND currency=?").bind(account,iso).first();
  return {code,remaining:row.remaining,currency:iso};
}

async function snapshot(db, account, owner, input) {
  const iso = currency(input);
  const voucher = input?.voucher ?? "";
  if (typeof voucher !== "string" || voucher.length > 100) fail("voucherInvalid",409);
  const wantsVoucher = Boolean(voucher.trim());
  if (wantsVoucher && !account) fail("login",401);
  if (wantsVoucher && voucher.trim().toUpperCase() !== code) fail("voucherInvalid",409);
  const row = await db.prepare(`WITH cart AS (SELECT data,version FROM carts WHERE id=?1 AND
      (id NOT GLOB 'g:*' OR touched>unixepoch()-2592000))
    SELECT (SELECT version FROM cart) AS version, (SELECT data FROM settings WHERE id='revision') AS revision,
      (SELECT remaining FROM shop_demo_vouchers WHERE account=?2 AND currency=?3) AS balance,
      (SELECT json_group_array(json_object('id',j.key,'qty',j.value,'name',json_extract(p.data,'$.name'),
        'kind',json_extract(p.data,'$.kind'),'image',json_extract(p.data,'$.image'),
        'active',json_extract(p.data,'$.active'),'price',CASE ?3 WHEN 'USD' THEN json_extract(p.data,'$.usdPrice')
        ELSE json_extract(p.data,'$.price') END)) FROM json_each((SELECT data FROM cart)) j
        LEFT JOIN products p ON p.id=j.key) AS items`).bind(owner,account || "",iso).first();
  if (wantsVoucher && !(row.balance > 0)) fail("voucherInvalid",409);
  const items = JSON.parse(row.items).map(({active,...item}) => {
    if (!active || !Number.isSafeInteger(item.price) || item.price < 1 ||
        !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 99) fail("cartChanged",409);
    return item;
  });
  const subtotal = items.reduce((sum,item) => sum + item.price*item.qty,0);
  if (!Number.isSafeInteger(subtotal) || subtotal > 99999999) fail("cartChanged",409);
  const discount = wantsVoucher ? Math.min(row.balance,subtotal) : 0;
  return {items,version:row.version,revision:row.revision,balance:row.balance,
    amounts:{currency:iso,subtotal,discount,shipping:0,total:subtotal-discount,taxMode:"unset"}};
}

export async function demoQuote(db, account, owner, input) {
  return (await snapshot(db,account,owner,input)).amounts;
}

export async function placeDemoOrder(db, account, owner, input) {
  if (!account) fail("login",401);
  if (input?.demo !== true || !uuid.test(input.key) || input.terms !== true ||
      !Number.isSafeInteger(input.expectedTotal) || input.expectedTotal < 0 || !languages.includes(input.lang)) fail("form",400);
  const previous = () => db.prepare("SELECT id FROM orders WHERE customer=? AND request_key=?").bind(owner,input.key).first();
  const existing = await previous();
  if (existing) return {id:existing.id};
  let quote;
  try {
    quote = await snapshot(db,account,owner,input);
  } catch (error) {
    // A parallel retry may have used the last credit between the two reads.
    const raced = await previous();
    if (raced) return {id:raced.id};
    throw error;
  }
  const {items,version,revision,balance,amounts} = quote;
  if (!items.length || amounts.total !== input.expectedTotal) {
    const raced = await previous();
    if (raced) return {id:raced.id};
    fail(items.length ? "cartChanged" : "emptyCart",409);
  }
  const id = "RGL-"+crypto.randomUUID().toUpperCase();
  const data = {name:"Demo",email:"",street:"",city:"",postal:"",country:"",items,...amounts,mode:"demo",lang:input.lang};
  const {currency:iso,discount} = amounts;
  // All three writes share a transaction. Only the checkout winning both the
  // basket revision and the grant balance can debit the grant or clear the cart.
  const insert = db.prepare(`INSERT OR IGNORE INTO orders(id,customer,request_key,data,status,created)
    SELECT ?,?,?,?,'new',? WHERE EXISTS(SELECT 1 FROM carts WHERE id=? AND version=?)
    AND EXISTS(SELECT 1 FROM settings WHERE id='revision' AND data=?)
    AND (?=0 OR EXISTS(SELECT 1 FROM shop_demo_vouchers WHERE account=? AND currency=? AND remaining=?))`)
    .bind(id,owner,input.key,JSON.stringify(data),new Date().toISOString(),owner,version,revision,discount,account,iso,balance);
  const won = "EXISTS(SELECT 1 FROM orders WHERE id=? AND customer=? AND request_key=?)";
  const writes = [insert];
  if (discount) writes.push(db.prepare("UPDATE shop_demo_vouchers SET remaining=remaining-? WHERE account=? AND currency=? AND "+won)
    .bind(discount,account,iso,id,owner,input.key));
  writes.push(db.prepare("UPDATE carts SET data='{}',version=version+1 WHERE id=? AND version=? AND "+won)
    .bind(owner,version,id,owner,input.key));
  const [result] = await db.batch(writes);
  if (result.meta.changes) return {id};
  const retry = await previous();
  if (retry) return {id:retry.id};
  fail("cartChanged",409);
}
