'use strict';

// Shares the day/night palette from ocLook. All selectors belong to one of the two
// workspace surfaces, so neither the native terminal nor the composer inherits them.
module.exports = `
[data-czek-workspace][hidden],[data-czek-workspace] [hidden] {display:none!important}
html[data-cw-review]:not([data-cw-compact]) body > #root > div.bg-background-base > header:where([data-tauri-drag-region]) + div { margin-right:var(--cw-width)!important; width:auto!important }
[data-czek-workspace]{
 --cw-border:var(--border-weak-base);--cw-hover:var(--surface-base-hover);
 --cw-green:var(--syntax-string,#76cb98);--cw-red:var(--syntax-critical,#f39c90);
 box-sizing:border-box;font:13px/1.45 var(--font-family-sans,system-ui,sans-serif);
 color:var(--text-base);background:var(--background-weak);-webkit-app-region:no-drag;app-region:no-drag;
}
[data-czek-workspace] *{box-sizing:border-box}
[data-czek-workspace] :is(button,input,textarea,select){font:inherit;color:inherit;letter-spacing:inherit;background:transparent;border:0;border-radius:6px}
[data-czek-workspace] :is(button,summary,select){cursor:pointer}
[data-czek-workspace] :is(button,summary,input,textarea,select,[tabindex]):focus-visible{outline:2px solid var(--czek-accent);outline-offset:-2px}
[data-czek-workspace] button{padding:4px 9px;min-height:28px;white-space:nowrap;line-height:20px}
[data-czek-workspace] button:hover{background:var(--cw-hover);color:var(--text-strong)}
[data-czek-workspace] button:disabled{opacity:.55;cursor:default}
[data-czek-workspace] button[aria-pressed=true]{color:var(--text-strong);background:var(--surface-base-active);font-weight:550}
[data-czek-workspace=queue]{display:flex;align-items:center;gap:8px;min-width:0;padding:3px 4px;font-size:12px;background:transparent}
[data-czek-workspace=queue] [role=status]{flex:1;min-width:0;color:var(--text-weak);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-czek-workspace=queue] [data-cw-mode][aria-pressed=true]{background:var(--czek-accent-weak);color:var(--text-interactive-base)}
[data-cw-actions]{display:flex;flex:none}
[data-cw-actions] button{width:26px;height:26px;border-radius:6px;cursor:pointer;font:16px/1 system-ui;color:var(--text-base)}
[data-cw-actions] button:hover{background:var(--surface-base-hover)}
[data-cw-actions] button:disabled{opacity:.35;cursor:default}
[data-czek-workspace] :is(p,h3){margin:0;padding:14px 12px;color:var(--text-weak);overflow-wrap:anywhere}
[data-czek-workspace] :is(small,kbd,.cw-count){font:inherit;font-size:11.5px;color:var(--text-weak);white-space:nowrap;font-variant-numeric:tabular-nums}
[data-czek-workspace] :is(.cw-head,.cw-foot,.cw-filters,.cw-query,.cw-search,.cw-sub,footer){display:flex;align-items:center;gap:6px;min-width:0}
[data-czek-workspace="quick"]{position:fixed;top:min(12vh,96px);margin:0;transform:translateX(-50%);border:1px solid var(--border-base);border-radius:14px;box-shadow:0 20px 70px #0005;padding:0;max-height:80vh;overflow:hidden}
[data-czek-workspace="quick"][open]{display:flex;flex-direction:column}
[data-czek-workspace="quick"]::backdrop{background:rgba(7,8,12,.44)}
[data-czek-workspace] .cw-query{padding:10px 12px 6px 16px}
[data-czek-workspace] .cw-query button{background:var(--surface-base);font-size:12px;color:var(--text-weak)}
[data-czek-workspace] .cw-query input{flex:1;min-width:0;padding:6px;font-size:16px;line-height:24px;color:var(--text-strong);outline:0}
[data-czek-workspace] .cw-filters{padding:4px 12px 10px;overflow-x:auto;flex-shrink:0;border-bottom:1px solid var(--cw-border);color:var(--text-weak)}
[data-czek-workspace] .cw-filters button[aria-pressed=true]{background:var(--czek-accent-weak);color:var(--text-interactive-base)}
#czek-quick-list{overflow:auto;max-height:min(52vh,470px);padding:6px 8px;overscroll-behavior:contain}
#czek-quick-list small{direction:rtl;text-align:left;unicode-bidi:plaintext}
#czek-quick-list [role=option]{display:flex;align-items:center;gap:12px;padding:8px 12px;cursor:pointer;min-height:38px;border-radius:8px}
#czek-quick-list [aria-selected=true]{background:var(--surface-base-active);color:var(--text-strong)}
#czek-quick-list [aria-selected=true] .cw-dot:not([data-state=run]){background:var(--czek-accent)}
#czek-quick-list .cw-dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--border-base)}
#czek-quick-list .cw-dot[data-state=waiting]{background:var(--czek-accent)}
#czek-quick-list .cw-dot[data-state=error]{background:var(--cw-red)}
#czek-quick-list .cw-dot[data-state=run]{background:var(--cw-green)}
#czek-quick-list .cw-dot[data-state=pin]{background:var(--czek-accent);border-radius:2px;transform:rotate(45deg)}
#czek-quick-list .cw-dot[data-state=cmd]{width:6px;height:6px;transform:rotate(45deg);border:1.5px solid var(--text-weak);border-width:1.5px 1.5px 0 0;background:none!important}
#czek-quick-list .cw-name{flex:1;min-width:0}
#czek-quick-list :is(.cw-name,small){display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#czek-quick-list h3{padding:10px 12px 4px;font-size:12px;font-weight:550}
[data-czek-workspace] footer{padding:9px 14px;gap:8px;border-top:1px solid var(--cw-border);color:var(--text-weak);font-size:12px;flex-wrap:wrap}
[data-czek-workspace] footer kbd{padding:1px 5px;color:var(--text-base);border:1px solid var(--border-base);border-radius:4px}
[data-czek-workspace] footer kbd:not(:first-child){margin-left:8px}

#czek-workspace{display:flex;flex-direction:column;position:fixed;top:var(--czek-tools-top,42px);right:0;bottom:0;width:var(--cw-width);max-width:100vw;z-index:90;border-left:1px solid var(--cw-border);overflow:visible}
[data-cw-shade]{display:none}
html[data-cw-compact][data-cw-review] [data-cw-shade]{display:block;position:fixed;inset:var(--czek-tools-top,42px) 0 0;background:#0005;z-index:89}
html[data-cw-compact] #czek-workspace{box-shadow:-20px 0 55px #0003}
#czek-workspace .cw-drag{position:absolute;inset:0 auto 0 -4px;width:7px;cursor:ew-resize;touch-action:none;z-index:2}
#czek-workspace .cw-drag:hover{background:var(--czek-accent-weak)}
#czek-workspace[data-cw-wide] .cw-drag{display:none}
@media(max-width:570px){#czek-workspace [data-cw-zoom]:not([aria-pressed=true]){display:none}}
#czek-workspace .cw-head{gap:2px;height:40px;padding:0 8px 0 0;flex-shrink:0;border-bottom:1px solid var(--cw-border);color:var(--text-weak)}
#czek-workspace .cw-tabs{display:flex;flex:1;align-self:stretch;min-width:0;margin-right:6px;overflow-x:auto;scrollbar-width:none}
#czek-workspace .cw-tab-box{position:relative;display:flex;flex:none;align-items:center;max-width:190px;border-right:1px solid var(--cw-border)}
#czek-workspace .cw-tab-box:hover{background:var(--cw-hover)}
#czek-workspace .cw-tab-box:has(>[aria-selected=true]){background:var(--background-base)}
#czek-workspace .cw-tab{display:flex;flex:1;align-items:center;gap:8px;min-width:0;height:100%;padding:0 26px 0 12px;overflow:hidden;border-radius:0;color:var(--text-weak);font-size:12.5px;text-align:left;text-overflow:ellipsis}
#czek-workspace .cw-tab svg{flex:none}
#czek-workspace .cw-tab:hover{background:none}
#czek-workspace .cw-tab[aria-selected=true]{color:var(--text-strong);font-weight:550}
#czek-workspace .cw-tab-x{position:absolute;right:4px;width:20px;height:20px;min-height:20px;padding:0;border-radius:5px;font-size:14px;line-height:18px;color:var(--text-weak);opacity:0}
#czek-workspace .cw-tab-box:is(:hover,:focus-within)>.cw-tab-x,#czek-workspace .cw-tab[aria-selected=true]+.cw-tab-x{opacity:1}
#czek-workspace .cw-tabs[data-tight] .cw-tab[aria-selected=false]{padding:0 13px;font-size:0;gap:0}
#czek-workspace .cw-tabs[data-tight] .cw-tab[aria-selected=false]+.cw-tab-x{display:none}
/* Prohlížeč a Plátno sedí pod pruhem záložek; jejich vlastní lišta se zavíracím křížkem a táhlo by byly podruhé */
#czek-workspace[data-cw-dock]>:not(.cw-drag,.cw-head){display:none!important}
html[data-cw-review]:not([data-czek-over]) :is([data-czek-br],[data-czek-fc]){top:calc(var(--czek-tools-top,42px) + 40px)!important;right:var(--wb-rail,0px);z-index:91;width:calc(var(--cw-width) - 1px)!important;min-width:0!important;max-width:none!important;box-shadow:none!important}
html[data-cw-review]:not([data-czek-over]):is(.czek-br-open,.czek-fc-open) body{margin-right:0!important}
html[data-cw-review]:not([data-czek-over]) [data-czek-fc] .fc-bar,html[data-cw-review]:not([data-czek-over]) [data-czek-br] :is(.br-bar>b,.br-x),html[data-cw-review]:not([data-czek-over]) :is(.fc-grip,.br-grip){display:none!important}
html[data-cw-review]:not([data-czek-over]) [data-czek-br] .br-bar{height:44px!important;flex:0 0 44px!important;padding:0 10px!important;-webkit-app-region:no-drag!important;app-region:no-drag!important}
html[data-cw-dragging] [data-czek-fc] iframe{pointer-events:none}
html[data-wb-rail] :is([data-czek-br-btn],[data-czek-fc-btn]){display:none!important}
#czek-workspace .cw-icon{font-size:17px;width:26px;height:26px;min-height:26px;padding:0;flex-shrink:0;text-align:center}
#czek-workspace .cw-fields{padding:12px 12px 10px;display:grid;grid-template-columns:100%;gap:8px;border-bottom:1px solid var(--cw-border)}
#czek-workspace :is(select,.cw-search,textarea){padding:6px 9px;border:1px solid var(--border-base);background:var(--background-base);border-radius:7px;width:100%;min-width:0}
#czek-workspace select{color:var(--text-strong);text-overflow:ellipsis}
#czek-workspace option{color:var(--text-base);background:var(--surface-base)}
#czek-workspace .cw-search{padding:3px 6px;gap:2px}
#czek-workspace .cw-search:focus-within{border-color:var(--czek-accent)}
#czek-workspace .cw-search input{outline:0;flex:1;min-width:0;padding:4px}
#czek-workspace .cw-count{padding:0 4px}
#czek-workspace .cw-sub{font-size:12px;color:var(--text-weak);gap:10px}
#czek-workspace .cw-sub span:first-child{margin-right:auto}
#czek-workspace .cw-body{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:0 12px 16px;scroll-padding:14px}
#czek-workspace :is(.cw-sub,.cw-notice,.cw-notes):empty{display:none}
#czek-workspace .cw-tip{padding:10px 0 4px;font-size:12px}
#czek-workspace :is(.cw-file,article){margin:8px 0 0;border-radius:8px;border:1px solid var(--cw-border);background:var(--background-base);overflow:hidden}
#czek-workspace .cw-file>summary{display:flex;gap:6px;align-items:center;padding:5px 6px 5px 10px;background:var(--surface-base);font-variant-numeric:tabular-nums}
#czek-workspace .cw-file>summary::before{content:"";width:6px;height:6px;margin-right:3px;flex-shrink:0;border:solid var(--text-weak);border-width:1.5px 1.5px 0 0;transform:rotate(45deg)}
#czek-workspace .cw-file[open]>summary::before{transform:rotate(135deg)}
#czek-workspace .cw-path{flex:1;min-width:0;font-size:12px;color:var(--text-strong);overflow-wrap:anywhere}
#czek-workspace .cw-mark{color:var(--text-weaker);font-size:13px}
#czek-workspace .cw-mark[aria-pressed=true]{background:color-mix(in srgb,var(--cw-green) 18%,transparent);color:var(--cw-green)}
#czek-workspace .cw-patch{overflow:auto;user-select:text;cursor:text;font:12px/1.65 var(--font-mono,monospace);tab-size:2}
#czek-workspace .cw-hunk{color:var(--text-weak);background:var(--background-weak);padding:4px 10px;overflow-wrap:anywhere}
#czek-workspace .cw-line{display:grid;grid-template-columns:4em 1.4em minmax(0,1fr);align-items:start;gap:2px;padding:1px 6px 1px 0;cursor:pointer}
#czek-workspace .cw-line code{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;color:var(--text-strong)}
#czek-workspace .cw-num{padding:0 6px;text-align:right;color:var(--text-weak);min-height:19px;line-height:inherit;border-radius:0}
#czek-workspace :is(.cw-add,.cw-line[data-kind="+"]){color:var(--cw-green)}
#czek-workspace :is(.cw-del,.cw-line[data-kind="-"]){color:var(--cw-red)}
#czek-workspace .cw-line:not([data-kind=" "]){background:color-mix(in srgb,currentColor 11%,transparent)}
#czek-workspace .cw-line:hover{box-shadow:inset 3px 0 var(--czek-accent)}
#czek-workspace .cw-line:hover .cw-num{color:var(--text-interactive-base)}
#czek-workspace .cw-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
#czek-workspace .cw-pair>:first-child{border-right:1px solid var(--cw-border)}
#czek-workspace .cw-pair .cw-line{grid-template-columns:3em 1em minmax(0,1fr);height:100%}
#czek-workspace .cw-gap{background:color-mix(in srgb,var(--text-weak) 5%,transparent)}
#czek-workspace .cw-layout{margin-left:auto;font-size:12px}
#czek-workspace .cw-open-file{font-size:14px}
#czek-workspace .cw-match{box-shadow:inset 0 0 0 1.5px var(--czek-accent)!important}
#czek-workspace .cw-link{color:var(--text-interactive-base);font-size:12px}
#czek-workspace .cw-more{display:block;width:100%;margin-top:8px;white-space:normal;overflow-wrap:anywhere}
#czek-workspace .cw-notice{padding:8px 12px;background:var(--czek-accent-weak);color:var(--text-strong)}
#czek-workspace .cw-notes{padding:12px;border-top:1px solid var(--cw-border);max-height:43%;overflow:auto;background:var(--surface-base)}
#czek-workspace .cw-notes strong{display:block;overflow-wrap:anywhere}
#czek-workspace textarea{margin:8px 0;resize:vertical;min-height:60px}
#czek-workspace .cw-foot{justify-content:space-between}
#czek-workspace .cw-primary{color:var(--czek-on-accent);background:var(--czek-accent-strong);font-weight:600}
#czek-workspace .cw-primary:hover{background:var(--czek-accent-hover)}
#czek-workspace .cw-edit{overflow:hidden;text-overflow:ellipsis;text-align:left;flex:1}
#czek-workspace article{padding:8px 12px 12px}
#czek-workspace .cw-turn{white-space:normal;text-align:left;font-weight:600;color:var(--text-strong);overflow-wrap:anywhere;padding:4px 0}
#czek-workspace article summary{color:var(--text-weak);font-size:12px;margin-top:4px}
#czek-workspace .cw-branch{margin-top:8px;border-top:1px solid var(--cw-border);padding-top:6px}
#czek-workspace .cw-branch>.cw-link{padding:0}
#czek-workspace .cw-msg{padding:10px 4px 6px;user-select:text}
#czek-workspace .cw-msg b{color:var(--text-weak);font-size:12px}
#czek-workspace .cw-msg p{white-space:pre-wrap;color:var(--text-base);padding:4px 0}
`;
