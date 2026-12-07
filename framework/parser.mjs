// Position coordinates follow the native lexer: one-based UTF-8 byte columns.
const encode = new TextEncoder();
const names = /^[A-Za-z_]\w*$/;
const reserved = new Set(["__proto__", "prototype", "constructor"]);
const ranks = new Map(Object.entries({or:1,and:2,"==":3,"!=":3,"<":4,"<=":4,">":4,">=":4,"+":5,"-":5,"*":6,"/":6}));
function fail(at, reason) {
  throw Object.assign(new SyntaxError(at.file+":"+at.line+":"+at.column+": "+reason),at);
}
function tokenize(source,file) {
  const pattern=/#[^\n]*|[ \t\r]+|\n|"(?:\\[^\n]|[^"\\\n])*"|[a-zA-Z_]\w*|[0-9]+(?:\.[0-9]+)?|==|!=|<=|>=|[()[\]+*/.,=<>!-]/gy;
  const tokens=[];let offset=0,line=1,column=1;
  while(offset<source.length){
    const at={file,line,column};pattern.lastIndex=offset;const m=pattern.exec(source);
    if(!m)fail(at,source[offset]==='"'?"Unterminated string":"Unexpected character");
    const text=m[0];offset=pattern.lastIndex;
    if(!/^[ \t\r#]/.test(text))tokens.push({text,at});
    if(text==="\n"){line++;column=1;}else column+=encode.encode(text).length;
  }
  tokens.push({text:"",at:{file,line,column}});return tokens;
}
export function compile(source,file="<source>") {
  const tokens=tokenize(source,file), classes=new Map(),contracts=new Map();let i=0,depth=0;
  const cur=()=>tokens[i], is=k=>cur().text===k;
  function take(k){if(!is(k))return false;i++;return true;}
  function need(k){if(!take(k))fail(cur().at,"Expected '"+k+"'");}
  function eol(){if(!is("")&&!take("\n"))fail(cur().at,"Expected end of line");while(take("\n")){}}
  function id(self=false){const t=cur();if(!names.test(t.text)||reserved.has(t.text)||(!self&&t.text==="self"))fail(t.at,"Expected a valid identifier");i++;return t.text;}
  function args(end){const out=[];if(!take(end)){do{out.push(expr());}while(take(","));need(end);}return out;}
  function enter(){if(++depth>128)fail(cur().at,"Nesting limit exceeded");}
  function expr(min=0){
    enter();const {text:t,at}=cur();let n,chain=0;
    if(take("["))n={op:"list",items:args("]")};
    else if(take("(")){n=expr();need(")");}
    else if(take("-")||take("!")||take("not"))n={op:"unary",t,expr:expr(7)};
    else if(take("new")){const type=id();need("(");n={op:"new",type,args:args(")")};}
    else if(/^["0-9]/.test(t)||["true","false","null"].includes(t)){i++;try{n={op:"value",value:JSON.parse(t)};}catch{fail(at,"Invalid literal");}}
    else n={op:"name",name:id(true)};
    n.at??=at;
    while(take(".")){
      if(++chain>128)fail(cur().at,"Expression too long");
      const at=cur().at,key=id();n=take("(")?{op:"call",base:n,key,args:args(")"),at}:{op:"member",base:n,key,at};
    }
    while((ranks.get(cur().text)||0)>min){
      if(++chain>128)fail(cur().at,"Expression too long");
      const op=tokens[i++];n={op:"binary",t:op.text,left:n,right:expr(ranks.get(op.text)),at:op.at};
    }
    depth--;return n;
  }
  function block(){
    enter();const out=[];
    while(!["","else","case","default","end"].includes(cur().text)){
      const at=cur().at;let n;
      if(take("if")){const test=expr();need("then");eol();const yes=block();let no=[];if(take("else")){eol();no=block();}need("end");n={op:"if",test,yes,no};}
      else if(take("while")){const test=expr();eol();const body=block();need("end");n={op:"while",test,body};}
      else if(take("for")){need("each");const name=id();need("in");const seq=expr();eol();const body=block();need("end");n={op:"each",name,seq,body};}
      else if(take("switch")){const test=expr(),cases=[];let fallback=[];eol();
        while(take("case")){const match=expr();eol();cases.push({match,body:block()});}
        if(take("default")){eol();fallback=block();}need("end");n={op:"switch",test,cases,fallback};}
      else if(take("let")||take("set")){let name;if(take("self")){need(".");name="self."+id();}else name=id();need("=");n={op:"assign",name,expr:expr()};}
      else if(take("return"))n={op:"return",expr:is("")||is("\n")?{op:"value",value:null,at}:expr()};
      else n={op:"eval",expr:expr()};
      out.push({...n,at});eol();
    }
    depth--;return out;
  }
  while(take("\n")){}
  while(!is("")){
    const at=cur().at,contract=take("interface");if(!contract)need("class");
    const name=id(),interfaces=[],methods=new Map();if(classes.has(name)||contracts.has(name))fail(at,"Duplicate type "+name);
    if(!contract && take("implements")){do{interfaces.push(id());}while(take(","));}eol();
    while(take("method")){const pos=cur().at,key=id(),keys=[];if(methods.has(key))fail(pos,"Duplicate method "+key);
      need("(");if(!take(")")){do{const k=id();if(keys.includes(k))fail(pos,"Duplicate parameter");keys.push(k);}while(take(","));need(")");}
      eol();let body=[],endLine=pos.line;if(!contract){body=block();endLine=cur().at.line;need("end");eol();}methods.set(key,{keys,body,at:pos,endLine});
    }
    need("end");eol();(contract?contracts:classes).set(name,{methods,implements:interfaces,at});
  }
  for(const [name,type] of classes)for(const iface of type.implements){
    if(!contracts.has(iface))fail(type.at,"Unknown interface "+iface);
    for(const [key,m] of contracts.get(iface).methods)if(type.methods.get(key)?.keys.length!==m.keys.length)fail(type.at,name+" must implement "+key);
  }
  return {classes,contracts};
}
