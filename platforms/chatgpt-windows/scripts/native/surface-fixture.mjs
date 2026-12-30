import assert from 'node:assert/strict';
import { wallpaperExpression } from '../../src/wallpaper.mjs';

// Isolated test sessions only. Never install fixture markup in a user window.
export async function exerciseSurfaces(renderer, owner, image, report) {
const snapshot = `(()=>{
  const alpha=color=>{const c=document.createElement('canvas');c.width=c.height=1;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,1,1);return x.getImageData(0,0,1,1).data[3]/255};
    return Object.fromEntries([...document.querySelectorAll('[data-prism-test]')].map(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect(),before=getComputedStyle(e,'::before'),after=getComputedStyle(e,'::after');return [e.id,{alpha:alpha(s.backgroundColor),background:s.backgroundColor,image:s.backgroundImage,mask:s.maskImage,beforeAlpha:alpha(before.backgroundColor),beforeImage:before.backgroundImage,afterAlpha:alpha(after.backgroundColor),afterImage:after.backgroundImage,width:r.width,height:r.height,pointer:s.pointerEvents}]}));
})()`;
  await renderer.evaluate(`(()=>{
    const section=document.createElement('section');section.id='prism-surface-fixture';section.style.cssText='width:500px;height:400px;position:fixed;inset:0;z-index:10000';
    section.innerHTML=\`<style>
      #prism-surface-fixture [data-prism-test]{width:300px;height:24px;background:rgb(45,45,45)}
      #prism-surface-fixture header::before{content:'';background:rgb(45,45,45);height:8px}
      #test-top-fade,#test-bottom-fade,#test-footer-background{background-image:linear-gradient(#181818,transparent)!important}
      #test-page-backing::before{content:'';position:absolute;inset:0;background:#181818}
      #test-page-backing::after{content:'';position:absolute;inset:0;background-image:linear-gradient(black,transparent)}
      #test-footer-wrapper::before{content:'';display:block;height:12px;background-image:linear-gradient(transparent,#181818)}
      #test-footer-wrapper::after{content:'';display:block;height:16px;background:#181818}
    </style>
    <div id="test-top-fade" data-prism-test class="MainContentTopFade-fixture"></div>
    <div class="thread-scroll-container"><div id="test-bottom-fade" data-prism-test class="background-fixture fade-fixture pointer-events-none"></div></div>
    <div data-thread-scroll-footer="true"><div id="test-footer-background" data-prism-test class="pointer-events-none bg-surface"></div></div>
    <main data-app-shell-main-surface="default"><div id="test-current-top-fade" data-prism-test class="pointer-events-none h-[var(--app-shell-content-fade-height)]" style="background-image:linear-gradient(#181818,transparent)"></div></main>
    <div class="thread-scroll-container"><div id="test-footer-wrapper" data-prism-test class="pointer-events-none"><div data-thread-scroll-footer="true"><div id="test-editor-mask" data-prism-test class="vertical-scroll-fade-mask" contenteditable="true" style="mask-image:linear-gradient(transparent,black 10%,black 90%,transparent)">Editor</div></div></div></div>
    <div id="test-panel" data-prism-test data-summary-panel-variant="summary"><header id="test-panel-header" data-prism-test></header></div>
    <div id="test-composer" data-prism-test data-composer-layout="multiline" data-composer-surface-variant="default" data-composer-dark><button id="test-button" data-prism-test>Control</button></div>
    <div id="test-card" data-prism-test class="[--resource-card-row-padding-x:0.75rem]"><div id="test-card-body" data-prism-test class="bg-surface"></div><pre><code><div id="test-code" data-prism-test class="bg-surface">Code</div></code></pre></div>
    <div role="dialog"><div id="test-dialog-panel" data-prism-test data-summary-panel-variant="summary"><header id="test-dialog-header" data-prism-test></header></div><div id="test-dialog-composer" data-prism-test data-composer-layout="multiline" data-composer-surface-variant="default"></div></div>\`;
    document.getElementById('root').append(section);
    const workspace=document.createElement('div');workspace.id='prism-shell-fixture';workspace.setAttribute('data-app-shell-workspace','true');
    workspace.style.cssText='position:fixed;left:20vw;top:10vh;width:65vw;height:75vh;pointer-events:none';
    workspace.innerHTML=\`<div id="test-shell-backing" data-prism-test data-app-shell-surface-backing="true" class="bg-surface pointer-events-none" style="position:absolute;inset:0;background:#181818"></div>
      <div data-app-shell-active-page="true"><div data-app-shell-page-surface="true" style="display:contents">
        <div id="test-page-backing" data-prism-test data-app-shell-surface-backing="true" style="pointer-events:none;position:absolute;inset:0"></div>
      </div></div>
      <main id="test-shell-main" data-prism-test data-app-shell-main-surface="default" class="bg-surface" style="position:absolute;inset:0;background:#181818"></main>\`;
    const fallback=document.createElement('div');fallback.style.cssText='visibility:hidden;position:fixed;inset:0';
    fallback.innerHTML='<main id="test-hidden-fallback" data-prism-test class="bg-surface" style="width:100vw;height:100vh;background:#181818"></main>';
    document.getElementById('root').append(workspace,fallback);
  })()`);
  const before=await renderer.evaluate(snapshot);
  const codeFontBefore=await renderer.evaluate(`getComputedStyle(document.getElementById('test-code')).fontFamily`);
  const applied=await renderer.evaluate(wallpaperExpression('apply',{runId:owner,image:image,settings:{controls:false},ttlMs:20000}));
  assert.ok(/^#[0-9a-f]{6}$/.test(applied.effectiveTheme?.accent));
  report.checks.wallpaperPaletteSampled=true;
  const fonts=await renderer.evaluate(`({root:getComputedStyle(document.getElementById('root')).fontFamily,button:getComputedStyle(document.getElementById('test-button')).fontFamily,code:getComputedStyle(document.getElementById('test-code')).fontFamily})`);
  assert.ok(fonts.root&&fonts.button&&fonts.root===fonts.button);
  assert.equal(fonts.code,codeFontBefore);
  report.checks.fontAppliedWithoutChangingCode=true;
  const after=await renderer.evaluate(snapshot);
  for(const key of ['test-shell-main','test-shell-backing'])assert.equal(after[key].alpha,0,key);
  assert.equal(after['test-hidden-fallback'].alpha,before['test-hidden-fallback'].alpha);
  assert.equal(await renderer.evaluate(`document.getElementById('test-hidden-fallback').hasAttribute('data-prism-wallpaper-surface')`),false);
  const page = 'test-page-backing';
  assert.equal(before[page].beforeAlpha,1);
  assert.notEqual(before[page].afterImage,'none');
  assert.equal(after[page].beforeAlpha,0,'Page backing still covers the conversation');
  assert.equal(after[page].afterImage,'none');
  assert.ok(applied.coverage.backing.count >= 2);
  await renderer.evaluate(`document.getElementById('test-page-backing').parentElement.removeAttribute('data-app-shell-page-surface');true`);
  const unknown = await renderer.evaluate(wallpaperExpression('status',{runId:owner}));
  assert.equal(unknown.coverage.backing.status,'fail','Unrecognized opaque backing must be reported');
  await renderer.evaluate(`document.getElementById('test-page-backing').parentElement.setAttribute('data-app-shell-page-surface','true');true`);
  report.checks.pageBackingPseudoLayersTransparent=true;
  report.checks.newAppShellMainAndBackingTransparent=true;
  report.checks.hiddenFallbackExcluded=true;
  assert.equal(after['test-top-fade'].image,'none'); assert.equal(after['test-top-fade'].alpha,0);
  assert.equal(after['test-bottom-fade'].image,'none'); assert.equal(after['test-bottom-fade'].alpha,0);
  assert.equal(after['test-footer-background'].image,'none');assert.equal(after['test-footer-background'].alpha,0);
  assert.equal(after['test-current-top-fade'].image,'none');assert.equal(after['test-current-top-fade'].alpha,0);
  for(const field of ['beforeImage','afterImage'])assert.equal(after['test-footer-wrapper'][field],'none');
  for(const field of ['beforeAlpha','afterAlpha'])assert.equal(after['test-footer-wrapper'][field],0);
  assert.deepEqual(after['test-editor-mask'],before['test-editor-mask']);
  report.checks.currentTopFadeAndFooterPseudoLayersTransparent=true;
  report.checks.editorScrollingMaskPreserved=true;
  report.checks.decorativeFadesRemoved=true;
  for(const key of ['test-panel','test-composer','test-card'])assert.ok(after[key].alpha>.7&&after[key].alpha<.8,key);
  assert.equal(after['test-panel-header'].alpha,0);assert.equal(after['test-panel-header'].beforeAlpha,0);
  assert.equal(after['test-card-body'].alpha,0);report.checks.panelsComposerCardsTranslucent=true;
  for(const key of ['test-button','test-code','test-dialog-panel','test-dialog-header','test-dialog-composer'])assert.deepEqual(after[key],before[key],key);
  report.checks.controlsCodeAndDialogsPreserved=true;
  for(const key of Object.keys(before))assert.deepEqual([after[key].width,after[key].height,after[key].pointer],[before[key].width,before[key].height,before[key].pointer],key);
  report.checks.layoutAndPointerBehaviorPreserved=true;
  assert.ok(applied.coverage.main.count && applied.coverage.backing.count && applied.coverage.title.count && applied.coverage.footer.count);
  assert.ok(Object.values(applied.coverage).every(role => role.status === 'pass'));
  // Simulate an occluded probe deterministically, even on a foreground desktop.
  for (const hidden of [false, true]) {
    await renderer.evaluate(`Object.defineProperty(document,'hidden',{configurable:true,value:${hidden}});true`);
    try {
      await renderer.evaluate(`document.getElementById('prism-wallpaper-style-v1').remove();
        document.getElementById('test-shell-main').removeAttribute('data-prism-wallpaper-surface');true`);
      const renewed=await renderer.evaluate(wallpaperExpression('renew',{runId:owner}));
      assert.equal((await renderer.evaluate(snapshot))['test-shell-main'].alpha,0,
        hidden ? 'Hidden renewal left main opaque' : 'Visible renewal left main opaque');
      if (hidden) assert.equal(renewed.coverage,null);
    } finally {
      await renderer.evaluate('delete document.hidden');
    }
  }
  report.checks.hiddenRenewalRestoresStyle=true;
  report.checks.renewalRestoresStyle=true;
  await renderer.evaluate(`document.getElementById('test-shell-main').style.setProperty('background-color','black','important');true`);
  const obstructed=await renderer.evaluate(wallpaperExpression('status',{runId:owner}));
  assert.equal(obstructed.coverage.main.status,'fail');
  await renderer.evaluate(`document.getElementById('test-shell-main').style.background='#181818';true`);
  report.checks.opaqueOverrideDetected=true;
  const neutral=await renderer.evaluate(wallpaperExpression('update',{runId:owner,theme:{mode:'off'}}));
  assert.equal(neutral.effectiveTheme,null);
  assert.ok((await renderer.evaluate(snapshot))['test-panel'].alpha<.7);
  report.checks.themeCanBeDisabledWithoutRemovingWallpaper=true;
  await renderer.evaluate(wallpaperExpression('remove',{runId:owner}));
  assert.deepEqual(await renderer.evaluate(snapshot),before);report.checks.nativeStylesRestored=true;
  return applied.coverage;
}
