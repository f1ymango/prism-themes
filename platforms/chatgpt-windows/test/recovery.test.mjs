import test from 'node:test';
import assert from 'node:assert/strict';
import { discoveryDue, visualHealth } from '../src/native/recovery.mjs';

test('late discovery backs off but remains eligible past eight attempts', () => {
  assert.ok(discoveryDue(null, 0));
  for (const [count, wait] of [[1,3000],[8,6000],[9,12000],[20,60000],[1000,60000]]) {
    assert.equal(discoveryDue({count,at:100},99+wait),false);
    assert.equal(discoveryDue({count,at:100},100+wait),true);
  }
});

test('decoded media alone cannot establish visual coverage', () => {
  const seen = {status:'pass',blocked:0,count:1};
  const view = {visible:true,surfaceCount:1,stylePresent:true,rootAttributePresent:true,
    coverage:{main:seen,backing:seen,title:seen,footer:seen}};
  assert.equal(visualHealth(view),'pass');
  assert.equal(visualHealth({...view,coverage:null}),'unobserved');
  assert.equal(visualHealth({...view,visible:false}),'obstructed');
  view.coverage.main = {status:'unobserved',blocked:0,count:0};
  assert.equal(visualHealth(view),'unobserved');
  view.coverage.footer = {status:'fail',blocked:1,count:1};
  assert.equal(visualHealth(view),'obstructed');
});
