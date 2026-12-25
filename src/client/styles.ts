// Colours come only from DSH's own theme variables, so dark mode and themes such
// as Claude style recolour the plugin along with everything else.

export const CSS = `
.dcc{--dcc-ink:var(--dsw-alias-label-primary,#0f1115);--dcc-soft:var(--dsw-alias-label-secondary,#61666b);--dcc-line:var(--dsw-alias-border-l2,#8884);--dcc-fill:color-mix(in srgb,var(--dcc-ink) 8%,transparent);--dcc-base:var(--dsw-alias-bg-base,#fff);--dcc-accent:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#4176e6));--dcc-bad:var(--dsw-alias-state-error-primary,#d33);--dcc-over:color-mix(in srgb,var(--dcc-base) 86%,transparent);--dcc-good:var(--dsw-alias-state-success-primary,#2a8);color:var(--dcc-ink);font-size:14px;line-height:1.5;box-sizing:border-box}
.dcc *,.dcc *::before{box-sizing:border-box}
.dcc :focus-visible{outline:2px solid var(--dcc-accent);outline-offset:2px}
.dcc h3{margin:28px 0 6px;font-size:15px;font-weight:600}
.dcc .dcc-sub{margin:0 0 8px;font-size:13px;font-weight:400;color:var(--dcc-soft);overflow-wrap:anywhere}
.dcc .dcc-hint{margin:0;font-size:13px;color:var(--dcc-soft)}
.dcc-bad{color:var(--dcc-bad);overflow-wrap:anywhere}.dcc-good{color:var(--dcc-good)}
.dcc-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;padding:0 12px;border:1px solid var(--dcc-line);border-radius:9px;background:transparent;color:var(--dcc-ink);font:inherit;font-size:13px;font-weight:500;white-space:nowrap;text-decoration:none;cursor:pointer}
.dcc a.dcc-btn{color:var(--dcc-ink)!important}
.dcc-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#8882)}
.dcc-btn:disabled{opacity:.5;cursor:default}
.dcc-btn[aria-pressed=true]{border-color:var(--dcc-accent);background:color-mix(in srgb,var(--dcc-accent) 14%,transparent)}
.dcc-btn[data-quiet]{border-color:transparent;padding:0 8px}
.dcc-btn[data-primary]{min-height:38px;border-color:transparent;background:var(--dsw-alias-button-primary-fill,var(--dcc-accent));color:var(--dsw-alias-label-primary-foreground,#fff)}
.dcc-btn[data-primary]:hover:not(:disabled){background:var(--dsw-alias-button-primary-fill,var(--dcc-accent));filter:brightness(1.08)}
.dcc-actions{display:flex;flex-wrap:wrap;gap:6px}

.dcc-gallery{display:flex;flex-direction:column;gap:16px;margin:12px 0}
.dcc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,var(--dcc-column)),1fr));gap:10px;align-items:start}
.dcc-tile{position:relative;border-radius:12px;min-width:0}
.dcc-pick{display:grid;place-items:center;position:relative;width:100%;aspect-ratio:var(--dcc-ratio);padding:0;border:0;border-radius:12px;overflow:hidden;background:var(--dcc-fill);cursor:pointer}
.dcc-pick:disabled{cursor:default}
.dcc-pick img{display:block;position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.dcc-tile[data-picked] .dcc-pick{box-shadow:0 0 0 3px var(--dcc-accent)}
.dcc-tile[data-status=queued] .dcc-pick{animation:dcc-wait 1.6s ease-in-out infinite alternate}
@keyframes dcc-wait{to{opacity:.55}}
.dcc-progress{position:absolute;left:0;bottom:0;height:3px;background:var(--dcc-accent);transition:width .3s}
.dcc-badge,.dcc-check,.dcc-stop,.dcc-views{position:absolute;border-radius:7px;background:var(--dcc-over);color:var(--dcc-ink)}
.dcc-badge{left:8px;bottom:8px;max-width:calc(100% - 16px);padding:1px 8px;font-size:12px;pointer-events:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dcc-check,.dcc-stop,.dcc-views button{top:8px;display:grid;place-items:center;width:26px;height:26px;padding:0;border:0}
.dcc-check{right:8px;border-radius:50%;background:var(--dcc-accent);color:var(--dsw-alias-label-primary-foreground,#fff);pointer-events:none}
.dcc-stop{right:8px;pointer-events:none;opacity:0}
.dcc-tile:hover .dcc-stop,.dcc-pick:focus-visible~.dcc-stop{opacity:1}
.dcc-views{left:8px;top:8px;display:flex;opacity:0}
.dcc-views button{border-radius:7px;background:transparent;color:inherit;cursor:pointer}
.dcc-views button:hover{background:var(--dcc-fill)}
.dcc-tile:hover .dcc-views,.dcc-views:focus-within,.dcc-pick:focus-visible~.dcc-views{opacity:1}
@media(hover:none){.dcc-views,.dcc-stop{opacity:1}}
.dcc-tile .dcc-problem{position:absolute;inset:10px 10px 74px;margin:0;font-size:12px;line-height:1.4;color:var(--dcc-soft);overflow:hidden;overflow-wrap:anywhere;pointer-events:none}
.dcc-btn.dcc-retry{position:absolute;left:8px;bottom:36px;background:var(--dcc-base)}

.dcc-views>span{display:flex}
.dcc-tile[data-hidden] .dcc-pick{opacity:.45}
.dcc-btn.dcc-hidden{align-self:flex-start;color:var(--dcc-soft)}

/* Tucked behind the message box, so the two read as one piece. */
.dcc-tray{container-type:inline-size;width:calc(100% - 2*var(--dsh-composer-side-clearance,16px));max-width:var(--dsh-composer-card-max-width,712px);margin:0 auto;padding:8px 10px;border:1px solid var(--dcc-line);border-radius:14px;background:color-mix(in srgb,var(--dcc-ink) 3%,var(--dcc-base))}
.dcc-row{display:flex;align-items:center;gap:10px;min-width:0}
.dcc-thumbs{display:flex;gap:6px;flex:0 1 auto;min-width:36px;overflow-x:auto;scrollbar-width:none}
.dcc-thumb{position:relative;flex:none;width:36px;height:36px;padding:0;border:0;border-radius:9px;overflow:hidden;background:var(--dcc-fill);cursor:pointer}
.dcc-thumb img{display:block;width:100%;height:100%;object-fit:cover}
.dcc-thumb span{position:absolute;right:2px;bottom:2px;min-width:14px;padding:0 3px;border-radius:4px;background:var(--dcc-over);color:var(--dcc-ink);font-size:10px;line-height:14px;text-align:center}
.dcc-count{flex:1 1 auto;color:var(--dcc-soft);font-size:13px;white-space:nowrap}
.dcc-count[hidden]{display:none}.dcc-scene{display:flex;flex:1;gap:6px;min-width:0}.dcc-scene input{flex:1;min-width:0}
.dcc-tray .dcc-actions{flex:none;flex-wrap:nowrap}
.dcc-error{display:flex;align-items:center;gap:8px;margin:0;font-size:13px;color:var(--dcc-bad);overflow-wrap:anywhere}
.dcc-error span{flex:1}.dcc-error+.dcc-row{margin-top:8px}
@container (max-width:760px){[data-many] .dcc-btn{padding:0 9px}[data-many] .dcc-btn span{display:none}}
@container (max-width:540px){[data-shrinks] .dcc-btn{padding:0 9px}[data-shrinks] .dcc-btn span{display:none}.dcc-count{overflow:hidden;font-size:0}}

.dcc-asking{padding:14px;border:1px solid var(--dcc-line);border-radius:14px}.dcc-asking strong{font-weight:600}
.dcc-asking textarea{width:100%;resize:vertical}

.dcc-wish{display:inline-flex;align-items:center;gap:6px;min-width:28px;height:28px;padding:0 6px;border:0;border-radius:8px;background:transparent;color:var(--dcc-soft);font-size:13px;white-space:nowrap;cursor:pointer}
.dcc-wish:hover,.dcc-wish[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover,#8882)}
.dcc-wish[data-set]{color:var(--dcc-ink)}
@media(max-width:640px){.dcc-wish span{display:none}}
.dcc-wishes{position:fixed;z-index:1000;display:flex;flex-direction:column;gap:14px;width:min(340px,calc(100vw - 16px));max-height:calc(100vh - 80px);overflow-y:auto;padding:14px;border:1px solid var(--dcc-line);border-radius:14px;background:var(--dsw-alias-bg-base,var(--dcc-base));box-shadow:0 8px 28px #0003}
.dcc-wishes header{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px;font-weight:600}
.dcc-wishes .dcc-choice legend{float:none;margin:0 0 4px}
.dcc-wishes .dcc-choice .dcc-btn{padding:0 10px}
.dcc-ratio{display:block;height:12px;border:1.5px solid currentColor;border-radius:2px}
.dcc-wishes .dcc-tick>span{display:flex;flex-direction:column}.dcc-wishes select{width:100%}

.dcc-panel{display:flex;flex-direction:column;gap:14px;height:100%;padding:16px;overflow-y:auto}
.dcc-marker{container-type:inline-size;display:flex;flex-direction:column;gap:10px;flex:none;outline:none!important}
.dcc-tools{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px}.dcc-tools>div{display:flex;align-items:center;gap:4px}
.dcc-btn[data-icon]{width:32px;padding:0}
.dcc-tools output{min-width:42px;font-size:12px;text-align:center;color:var(--dcc-soft)}
.dcc-tools .dcc-brush{flex:1 1 200px}
.dcc-view{--dcc-high:60vh;overflow:hidden;border-radius:12px}
.dcc-view[data-zoomed]{height:min(var(--dcc-high),100cqw/var(--dcc-ratio));overflow:auto}
.dcc-view .dcc-stage{width:calc(min(100%,var(--dcc-high)*var(--dcc-ratio))*var(--dcc-zoom));aspect-ratio:var(--dcc-ratio)}.dcc-view[data-zoomed] .dcc-stage{border-radius:0}
.dcc-ring{position:absolute;aspect-ratio:1;border:1.5px solid #fff;border-radius:50%;corner-shape:round;box-shadow:0 0 0 1px #000,inset 0 0 0 1px #000;transform:translate(-50%,-50%);pointer-events:none}.dcc-ring[data-erase]{border-style:dashed}.dcc-ring[hidden]{display:none}
/* Other plugins keep dialogs off the edges of the window. This one fills it, but in the desktop app DSH's title bar lies on top. */
.dcc-large{position:fixed;inset:0;max-width:none!important;max-height:none!important;z-index:1000;display:flex;flex-direction:column;gap:10px;padding:calc(14px + var(--dsh-frame-top-clearance,0px)) 16px 14px;background:var(--dcc-base);outline:none!important}
.dcc-large .dcc-tools .dcc-brush{flex:0 1 260px}.dcc-large .dcc-btn[data-primary]{margin-left:auto}
.dcc-large .dcc-view{display:flex;flex:1;min-height:0;height:auto;container-type:size;--dcc-high:100cqh}
.dcc-large .dcc-stage{margin:auto}
.dcc-stage{position:relative;flex:none;width:100%;margin:0 auto;border-radius:12px;overflow:hidden;background:var(--dcc-fill)}
.dcc-stage img,.dcc-stage canvas{position:absolute;inset:0;display:block;width:100%;height:100%;user-select:none}
.dcc-stage canvas{opacity:.55;pointer-events:none}
.dcc-stage canvas[data-marking]{pointer-events:auto;cursor:crosshair;touch-action:none}.dcc-stage canvas[data-marking=point]{cursor:pointer}
.dcc-bring{display:flex;flex-direction:column;align-items:flex-start;gap:6px}
.dcc-find{display:flex;gap:6px}.dcc-find input{flex:1;min-width:0}
.dcc-repair{display:flex;align-items:center;gap:10px}.dcc-repair .dcc-btn{flex:none}
.dcc-compare{touch-action:pan-y}
.dcc-compare img{object-fit:contain}
.dcc-compare img+img{clip-path:inset(0 0 0 var(--dcc-part))}
.dcc-edge{position:absolute;top:0;bottom:0;left:var(--dcc-part);width:2px;margin-left:-1px;background:var(--dcc-base);box-shadow:0 0 0 1px var(--dcc-ink);pointer-events:none}
.dcc-badge[data-right]{left:auto;right:8px}
.dcc-compare input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ew-resize}
.dcc-compare:focus-within{outline:2px solid var(--dcc-accent);outline-offset:2px}
.dcc-with{display:flex;align-items:center;gap:8px;min-width:0;font-size:13px}.dcc-with select{min-width:0}
.dcc-tick{display:flex;align-items:baseline;gap:8px;font-size:13px}.dcc-tick input{accent-color:var(--dcc-accent)}
.dcc-again{margin-top:8px}
.dcc-form{display:flex;flex-direction:column;gap:12px}
.dcc-field{display:flex;flex-direction:column;gap:4px;font-weight:500}
.dcc-brush{display:flex;align-items:center;gap:10px;font-size:13px}.dcc-brush input{flex:1;accent-color:var(--dcc-accent)}
.dcc-choice{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;border:0}.dcc-choice legend{float:left;margin:5px 6px 0 0;padding:0;font-weight:500}
.dcc-versions{display:flex;flex-wrap:wrap;gap:10px}
.dcc-version{width:84px;padding:0;border:0;background:none;color:inherit;font:inherit;font-size:12px;text-align:left;cursor:pointer}
.dcc-version:disabled{opacity:.5;cursor:default}
.dcc-version img,.dcc-blank{display:block;width:84px;height:84px;border-radius:10px;object-fit:cover;background:var(--dcc-fill)}
.dcc-version[aria-current=true] img,.dcc-version[aria-current=true] .dcc-blank{box-shadow:0 0 0 3px var(--dcc-accent)}
.dcc-versions{padding:3px}
.dcc-panel summary{cursor:pointer;color:var(--dcc-soft)}
.dcc-details{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:8px 0 0;font-size:13px}.dcc-details dt{color:var(--dcc-soft)}.dcc-details dd{margin:0;overflow-wrap:anywhere}
.dcc-overlay{position:fixed;inset:0 0 0 auto;z-index:60;width:min(460px,100vw);border-left:1px solid var(--dcc-line);background:var(--dcc-base);display:flex;flex-direction:column}
.dcc-overlay header{display:flex;align-items:center;justify-content:space-between;padding:calc(12px + var(--dsh-frame-top-clearance,0px)) 16px 0}
.dcc-overlay .dcc-panel{flex:1;min-height:0}

/* Same measures as DSH's own pages, so switching between them moves nothing. */
.dcc-shelf{outline:none!important;width:100%;height:100%;overflow:auto;scrollbar-gutter:stable;background:var(--dcc-base)}
.dcc-shelf-page{display:flex;flex-direction:column;gap:16px;max-width:calc(960px + 2*clamp(24px,4vw,48px));margin:0 auto;padding:0 clamp(20px,4vw,48px) 48px}
.dcc-shelf header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px 16px;padding-top:28px}
[data-platform=darwin] .dcc-shelf header{padding-top:calc(28px + var(--dsh-frame-top-clearance,0px))}
.dcc-shelf h1{margin:0;font-size:20px;line-height:28px;font-weight:500}
.dcc-shelf h2{margin:8px 0 10px;font-size:13px;line-height:20px;font-weight:500;color:var(--dcc-soft)}
.dcc-shelf header input{flex:1}
.dcc-shelf .dcc-pick img{object-fit:cover}
.dcc-shelf .dcc-views a{display:grid;place-items:center;width:26px;height:26px;border-radius:7px;color:inherit!important}
.dcc-shelf .dcc-views a:hover{background:var(--dcc-fill)}
.dcc-shelf-page>.dcc-btn{align-self:center}
.dcc-shelf header>div{display:flex;flex:0 1 400px;gap:8px}.dcc-shelf header .dcc-btn{min-height:36px}
.dcc-shelf-day{position:relative;display:flex;align-items:center;gap:10px;min-height:26px;margin:8px 0 10px}.dcc-shelf-day h2{margin:0}
.dcc-shelf-day .dcc-mark{position:static;flex:none}.dcc-shelf section:hover .dcc-shelf-day .dcc-mark,.dcc-shelf[data-selecting] .dcc-mark{opacity:1}
.dcc-shelf-bar{position:sticky;top:8px;z-index:2;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 8px 8px 14px;border:1px solid var(--dcc-line);border-radius:12px;background:var(--dcc-base)}
.dcc-shelf-bar>span{flex:1 1 200px;font-size:13px}.dcc-shelf-bar small{display:block;font-size:12px!important}
.dcc-btn[data-danger]{border-color:var(--dcc-bad);color:var(--dcc-bad)}
.dcc-mark{position:absolute;top:8px;right:8px;display:grid;place-items:center;width:26px;height:26px;padding:0;border:2px solid var(--dcc-soft);border-radius:50%;background:var(--dcc-over);color:var(--dsw-alias-label-primary-foreground,#fff);cursor:pointer;opacity:0}
.dcc-mark[aria-checked=true]{border-color:var(--dcc-accent);background:var(--dcc-accent)}
.dcc-tile:hover .dcc-mark,.dcc-mark:focus-visible,.dcc-mark[aria-checked=true],.dcc-pick[aria-pressed]~.dcc-mark{opacity:1}
@media(hover:none){.dcc-mark{opacity:1}}

.dcc-settings h3:first-child,.dcc-settings section:first-child h3{margin-top:8px}
.dcc-setting{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 24px;padding:12px 0;border-top:1px solid var(--dcc-line)}
.dcc-setting>div:first-child{flex:1 1 240px;min-width:0}
.dcc-label{font-weight:500}
.dcc-control{display:flex;flex:0 1 auto;gap:8px;max-width:100%}
.dcc input[type=text],.dcc input[type=number],.dcc select,.dcc textarea{min-height:36px;min-width:0;padding:6px 10px;border:1px solid var(--dcc-line);border-radius:9px;background:var(--dcc-base);color:var(--dcc-ink);font:inherit;font-size:14px;font-weight:400}
.dcc textarea{width:100%;resize:vertical}
.dcc-control input[type=text],.dcc-control select{width:260px;flex:0 1 auto}.dcc-control input[type=number]{width:80px}.dcc-control textarea{width:320px}
.dcc-settings{container-type:inline-size}
@container (max-width:560px){.dcc-setting>.dcc-control:has(select,input[type=text]){flex:1 1 100%}.dcc-setting>.dcc-control>:is(select,input[type=text]){flex:1 1 auto;width:100%}}
.dcc-switch{appearance:none;position:relative;flex:none;width:40px;height:24px;margin:0;border-radius:12px;background:var(--dsw-alias-border-l3,#8888);cursor:pointer;transition:background .15s}
.dcc-switch::before{content:"";position:absolute;left:3px;top:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .15s}
.dcc-switch:checked{background:var(--dcc-accent)}.dcc-switch:checked::before{transform:translateX(16px)}.dcc-switch:disabled{opacity:.5}
.dcc-setup{padding:12px 0 4px}
.dcc-settings section>.dcc-actions{margin:12px 0 0}.dcc-settings section+section>h3{margin-top:28px}.dcc-settings h3+.dcc-hint{margin-bottom:10px}
.dcc-options{min-width:0;margin:12px 0;padding:4px 0;border:1px solid var(--dcc-line);border-radius:9px}
/* The list fades out at an edge while there is more behind it. Without scroll timelines only the scrollbar shows that. */
@property --dcc-above{syntax:'<length>';inherits:false;initial-value:0px}
@property --dcc-below{syntax:'<length>';inherits:false;initial-value:0px}
@keyframes dcc-more{0%{--dcc-above:0px;--dcc-below:40px}8%{--dcc-above:40px}92%{--dcc-below:40px}100%{--dcc-above:40px;--dcc-below:0px}}
.dcc-list{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dcc-ink) 40%,transparent) transparent;display:flex;flex-direction:column;gap:2px;max-height:420px;padding:4px 12px;overflow-y:auto;mask-image:linear-gradient(transparent,#000 var(--dcc-above),#000 calc(100% - var(--dcc-below)),transparent);animation:dcc-more linear both;animation-timeline:scroll(self)}
.dcc-list>*{flex:none}
.dcc-options legend{margin-left:8px;padding:0 4px;font-weight:500}
.dcc-options label{display:flex;align-items:baseline;gap:8px;min-width:0}.dcc-options span{overflow-wrap:anywhere}.dcc-options small{margin-left:auto;color:var(--dcc-soft);text-align:right;overflow-wrap:anywhere}
.dcc-model{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 12px}.dcc-model input[type=text]{min-height:30px;width:240px;font-size:13px}
.dcc-options input{accent-color:var(--dcc-accent)}
@media(prefers-reduced-motion:reduce){.dcc *:not(.dcc-list),.dcc *::before{animation:none!important;transition:none!important}}
`
