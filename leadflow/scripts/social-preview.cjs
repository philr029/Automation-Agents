/* eslint-disable @typescript-eslint/no-require-imports -- a standalone script run with plain node, outside the app's module system */
const { chromium } = require('playwright'); const fs = require('fs');
// Renders public/brand/social-preview.png from the wordmark. Needs Playwright (not a project dependency).
(async()=>{ const logo = fs.readFileSync(process.argv[2],'utf8');
const html=`<html><body style="margin:0"><div style="width:1200px;height:630px;box-sizing:border-box;padding:72px 80px;background:#0b0b0d;background-image:linear-gradient(180deg,transparent 35%,rgba(41,151,255,.22));color:#f5f5f7;font-family:Inter,'Helvetica Neue',Arial,sans-serif;display:flex;flex-direction:column;justify-content:space-between">
<div style="display:flex;align-items:center;gap:18px;font-size:34px;color:#b4b4ba"><span style="display:inline-flex;height:44px">${logo.replace('<svg','<svg style="height:44px;width:auto"')}</span><span>Connect</span></div>
<div><div style="font-size:92px;line-height:1.02;font-weight:700;letter-spacing:-0.035em">Connect. Automate.<br>Synchronise.</div>
<div style="margin-top:28px;font-size:30px;line-height:1.4;color:#b4b4ba;max-width:900px">Dynamics 365, WordPress and your enquiries kept in step, with a person approving what is published.</div></div>
<div style="display:flex;gap:14px;font-size:22px;font-weight:600"><span style="padding:8px 18px;border-radius:999px;border:1px solid #2a2a2e;color:#2997ff">Dynamics 365</span><span style="padding:8px 18px;border-radius:999px;border:1px solid #2a2a2e;color:#2997ff">WordPress</span><span style="padding:8px 18px;border-radius:999px;border:1px solid #2a2a2e;color:#2997ff">Lead automation</span></div>
</div></body></html>`;
const b=await chromium.launch(); const p=await b.newPage({viewport:{width:1200,height:630},deviceScaleFactor:1}); await p.setContent(html); await p.screenshot({path:process.argv[3]}); await b.close(); })();
