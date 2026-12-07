export const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
})[c]);

// Rows contain display text and application-local links. Labels and values are escaped here.
function localPath(value) {
  return typeof value === "string" && /^\/(?!\/)/.test(value) && !/[\\\x00-\x1f]/.test(value) ? escapeHtml(value) : "";
}
function productLink(row,body,css) {
  const href=localPath(row.href);
  return href ? `<a class="${css}" href="${href}">${body}</a>` : `<span class="${css}">${body}</span>`;
}
export function productCard(row) {
  const photo=`<img loading="lazy" src="${localPath(row.image)}" alt="${escapeHtml(row.name)}">`;
  return `<article class="card">${productLink(row,photo,"product-image")}<div class="card-info"><div>${productLink(row,escapeHtml(row.name),"card-name")}<div class="muted small">${escapeHtml(row.kind)}</div></div><span class="price">${escapeHtml(row.price)}</span></div></article>`;
}
export function collection(rows,mode,columns) {
  if (mode!=="table") return '<div class="product-grid">'+rows.map(productCard).join("")+'</div>';
  const heads=columns.map(([key,label])=>`<th scope="col" class="${key==="price"?"num":""}">${escapeHtml(label)}</th>`).join("");
  const body=rows.map(row=>{
    const cells=columns.map(([key])=>{
      if (key==="name") {
        const name=`<img class="table-product-photo" loading="lazy" src="${localPath(row.image)}" alt=""><span>${escapeHtml(row.name)}</span>`;
        return '<th scope="row">'+productLink(row,name,"table-product")+'</th>';
      }
      return `<td class="${key==="price"?"num":""}">${escapeHtml(row[key])}</td>`;
    }).join("");
    return "<tr>"+cells+"</tr>";
  }).join("");
  return `<div class="rgl-table-wrap"><table class="rgl-table"><thead><tr>${heads}</tr></thead><tbody>${body}</tbody></table></div>`;
}
