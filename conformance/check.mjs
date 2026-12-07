import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compile,runtime } from "../framework/language.mjs";

const read = name => readFileSync(new URL(name,import.meta.url),"utf8");
const native = fileURLToPath(new URL("../build/rgl",import.meta.url));
const cases=JSON.parse(read("./cases.json"));
for (const test of cases) {
  const file=fileURLToPath(new URL(test.id+".rgl",import.meta.url));
  const child=spawnSync(native,test.syntax?["check",file]:["run",file,"Case.run",JSON.stringify(test.args||[])],{encoding:"utf8"});
  if(child.error)throw child.error;
  let value,error;
  try {
    const vm=runtime(compile(read(test.id+".rgl"),file));
    if(!test.syntax)value=await vm.invoke(await vm.object("Case",[]),"run",test.args||[]);
  }catch(e){error=e;}
  if(test.syntax){
    assert.notEqual(child.status,0,test.id);assert.ok(child.stderr.includes(file+":"+test.syntax.join(":")+":"),child.stderr);
    assert.deepEqual([error?.line,error?.column],test.syntax,test.id);
  }else if(test.error){
    assert.notEqual(child.status,0,test.id);assert.ok(child.stderr.includes(test.error),child.stderr);
    assert.ok(error?.message.includes(test.error),test.id+" "+error?.message);
  }else {
    assert.equal(child.status,0,child.stderr);if(error)throw error;
    assert.deepEqual(JSON.parse(child.stdout),test.value,test.id+" native");assert.deepEqual(value,test.value,test.id+" worker");
  }
}
console.log(cases.length+" identical RGL fixtures passed both runtimes");
