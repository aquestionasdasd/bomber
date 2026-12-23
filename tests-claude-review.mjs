// No CLI, account, network, or model calls in these tests.
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {review} from './scripts/claude-review.mjs';

const dir=mkdtempSync(join(tmpdir(),'bomber-review-test-'));
const file=join(dir,'01-request.md'),out=join(dir,'01-claude.md');
try {
  const never=()=>assert.fail('unexpected CLI call');
  assert.throws(()=>review('other.md',never),/request/);
  for(const value of ['', 'Authorization: Bearer dummy', 'ghp_'+'x'.repeat(24)]) {
    writeFileSync(file,value);
    assert.throws(()=>review(file,never),/テキスト|認証/);
  }
  const request='A small patch, not a shell command';
  writeFileSync(file,request);
  const mock=reply=>(args,opts)=>{
    assert.notEqual(opts.cwd,process.cwd());
    if(args[0]==='auth')return {status:0,stdout:'{"loggedIn":true}'};
    for(const flag of ['--restricted','--strict-mcp-config','--no-session-persistence','--no-chrome','--disable-slash-commands'])assert.ok(args.includes(flag));
    assert.equal(args[args.indexOf('--tools')+1],'');
    assert.equal(args[args.indexOf('--permission-mode')+1],'dontAsk');
    assert.equal(args[args.indexOf('--model')+1],'claude-opus-5-6');
    assert.equal(args[args.indexOf('--effort')+1],'high');
    assert.equal(opts.input,request);
    assert.ok(!args.includes(request));
    return {status:0,stdout:JSON.stringify(reply)};
  };
  assert.throws(()=>review(file,()=>({status:1})),/ログイン/);
  assert.throws(()=>review(file,mock({is_error:true,result:'PASS'})),/判定/);
  assert.throws(()=>review(file,mock({result:'maybe PASS'})),/判定/);
  assert.throws(()=>review(file,mock({result:'PASS'})),/Opus/);
  assert.equal(existsSync(out),false);
  for(const status of ['NEEDS_EVIDENCE','REQUEST_CHANGES','PASS']){
    const result=status+'\nReview only';
    assert.equal(review(file,mock({result,modelUsage:{'claude-opus-5-6':{}}})).status,status);
    assert.equal(readFileSync(out,'utf8'),result+'\n');
    assert.throws(()=>review(file,never),/レビュー済み/);
    unlinkSync(out);
  }
  console.log('PASS offline Claude review boundaries, verdicts, negative cases and duplicate prevention');
} finally {
  for(const f of [file,out])if(existsSync(f))unlinkSync(f);
  rmdirSync(dir);
}
