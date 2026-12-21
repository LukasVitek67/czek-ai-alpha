// czek-guard: nástroj design – agent ovládá plátno czek-ai = FigCraft (storytold/figcraft, MIT/Apache) v panelu okna
// czek-ai. Akce jdou přes HTTP do czek-ai (CZEK_DESIGN_URL, 127.0.0.1 + token) a ta je provede oficiálním API webového
// vydání FigCraftu (window.figcraft = stejné příkazy jako MCP server FigCraftu). screenshot s otázkou → model s viděním.
import { describe } from './look.mjs';

export const DESIGN_PROMPT = 'You are reviewing a UI design (a render from a design tool) for a designer who cannot see it. Describe precisely what is on it: layout, hierarchy, typography, colours, spacing, imagery. Then judge it like a senior product designer: what looks generic or "AI-made", what is misaligned, crowded, unbalanced, hard to read or inconsistent, and the 3 changes that would improve it most. Be concrete (name the element and where it is), no preamble.';

export async function callDesign(url, action, body, timeoutMs = 150000) {
  const r = await fetch(`${url}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  const j = await r.json().catch(() => ({ error: 'HTTP ' + r.status }));
  if (j.error) throw new Error(j.error);
  return j;
}

// designMain returns JSON followed by its autosave line. Only actual, populated
// boards count. Do not mark a partial render or a failed save as a finished design.
export function htmlBoardsReady(result, widths) {
  const match = /^([^\r\n]+)\r?\n\(saved to .+\.figcraft\)\s*$/i.exec(result);
  if (!match) return false;
  let drawn;
  try { drawn = JSON.parse(match[1])?.drawn; } catch { return false; }
  if (!Array.isArray(drawn) || !drawn.length) return false;
  const custom = Array.isArray(widths) ? widths.map(Number).filter(n => n >= 280 && n <= 3840).slice(0, 4) : [];
  return (custom.length ? custom : [1440, 390]).every(width => drawn.some(board =>
    Number.isInteger(board?.id) && board.id >= 0 && board.width === width && board.height > 0 && board.layers > 0));
}

const parseJson = (v, what) => {
  if (v == null || v === '') return undefined;
  if (typeof v === 'object') return v;
  try { return JSON.parse(String(v)); } catch (e) { throw new Error(`${what} is not valid JSON: ${e.message}`); }
};

/** @param {{ designUrl?: () => string|undefined, visionUrl?: () => string|undefined }} o */
export function designTool(plug, ctx, o = {}) {
  const z = plug.tool.schema;
  const layer = z.object({
    name: z.string().optional(), x: z.number(), y: z.number(), width: z.number(), height: z.number(),
    color: z.string(), text: z.string().optional(), size: z.number().optional(), font: z.string().optional(),
  });
  const board = z.object({ height: z.number(), background: z.string(), layers: z.array(layer) });
  return plug.tool({
    description: [
      'Design on the czek-ai canvas: FigCraft, a full Figma-like editor (frames, auto layout, components and variants, styles, variables, vector networks, prototypes, Developer Mode code export) shown in a panel next to this chat. The user sees every change live and can edit too.',
      'Actions:',
      '- html (html? | path?, name?, widths?): BEST way to draw a website/UI on the canvas. Pass a complete HTML document (with CSS in <style>) or a project .html file path; czek-ai renders it invisibly at 1440 and 390 px and returns editable FigCraft layers and saved PNG previews. Inspect the previews before coding.',
      '- draft (name, desktop, mobile): start a new responsive concept and render both boards automatically. Pass desktop and mobile as objects. Coordinates are relative to the 1440 px and 390 px boards. Use #RRGGBB colours and include actual headings and a primary action. Layers with text are editable type, other layers are shapes.',
      '- status: inspect open documents and their outline when continuing an existing design.',
      '- commands (filter): find commands and their params, e.g. filter "node.", "layout", "component", "text", "inspect.code", "template".',
      '- run (command, params): run one FigCraft command, e.g. node.create {type:"frame", name, x, y, width, height, props:{fill, layout:{mode:"vertical"}, gap, padding}}, node.set {ids, props}, file.newFromTemplate {template}, component.create, instance.create, inspect.code {id, language:"html"|"react"|"css"}, inspect.designContext.',
      '- batch (commands: [{command, params, as?}], label): several commands as one undo step; later steps refer to earlier results with {"$ref": "name"}.',
      '- inspect (id?, depth?, fields?, outline?): the document or one layer as JSON.',
      '- screenshot (ids?, scale?, question?): render frames/layers to a PNG in the project; with question a vision model critiques it.',
      '- new (template?: mobile-app|landing-page|dashboard|design-system|wireframe-kit|social-posts|slides|icon-set), open (path), save (path?): documents are saved to design/<name>.figcraft in the project automatically after every change.',
      '- raw (method, params): any FigCraft control method (ui.inspect, ui.key, ui.pointer, document.inspect…).',
      'Load the czek-design skill for the conventions (coordinates, auto layout, components, colours) before designing.',
    ].join('\n'),
    args: {
      action: z.enum(['status', 'html', 'draft', 'commands', 'run', 'batch', 'inspect', 'screenshot', 'new', 'open', 'save', 'raw']).describe('What to do.'),
      html: z.string().optional().describe('html: a complete HTML document with inline CSS in <style> to convert into real editable FigCraft layers.'),
      widths: z.array(z.number()).optional().describe('html: viewport widths to render (default [1440, 390]).'),
      command: z.string().optional().describe('run: the FigCraft command id, e.g. "node.create".'),
      params: z.string().optional().describe('run/raw: the command parameters as a JSON object string, e.g. {"type":"frame","width":390,"height":844}.'),
      commands: z.string().optional().describe('batch: JSON array of steps [{"command":"node.create","as":"card","params":{…}}, …].'),
      desktop: board.optional().describe('draft: desktop board, 1440 px wide.'),
      mobile: board.optional().describe('draft: phone board, 390 px wide.'),
      layout: z.string().optional().describe('Legacy draft input. Prefer desktop and mobile objects.'),
      label: z.string().optional().describe('batch: undo step name.'),
      filter: z.string().optional().describe('commands: text to look for in command ids and labels.'),
      id: z.union([z.number(), z.string()]).optional().describe('inspect: a layer id.'),
      ids: z.string().optional().describe('screenshot: JSON array of layer ids to render, e.g. [3,18]; default the selection or the top-level frames.'),
      depth: z.number().optional().describe('inspect/status: tree depth.'),
      fields: z.string().optional().describe('inspect: JSON array of layer keys to include, e.g. ["name","type","width","height","fills"].'),
      outline: z.boolean().optional().describe('inspect: compact tree (default true when fields is not given).'),
      scale: z.number().optional().describe('screenshot: render scale (default 1).'),
      question: z.string().optional().describe('screenshot: what a vision model should judge on the render.'),
      template: z.string().optional().describe('new: starter template id.'),
      name: z.string().optional().describe('new: document name.'),
      path: z.string().optional().describe('open/save: file path inside the project.'),
      method: z.string().optional().describe('raw: control method name.'),
    },
    async execute(args, toolCtx) {
      const url = (o.designUrl || (() => process.env.CZEK_DESIGN_URL))();
      if (!url) return 'The czek-ai canvas is not available (this OpenCode is not running inside czek-ai).';
      const dir = toolCtx?.directory || ctx?.directory || process.cwd();
      const a = args.action;
      try {
        const body = { dir, command: args.command, label: args.label, filter: args.filter, id: args.id, depth: args.depth, outline: args.outline, scale: args.scale, template: args.template, name: args.name, path: args.path, method: args.method, html: args.html, widths: args.widths };
        body.params = parseJson(args.params, 'params');
        body.commands = parseJson(args.commands, 'commands');
        if (a === 'draft') {
          if (args.desktop || args.mobile) body.layout = { desktop: args.desktop, mobile: args.mobile };
          else body.layout = parseJson(args.layout, 'layout');
          if (!body.layout?.desktop || !body.layout?.mobile) {
            return 'design draft failed: pass both desktop and mobile objects with height, background and layers.';
          }
        }
        body.ids = parseJson(args.ids, 'ids');
        body.fields = parseJson(args.fields, 'fields');
        const r = await callDesign(url, a, body);
        let text = r.text || 'ok';
        const q = String(args.question || '').trim();
        if (a === 'screenshot' && q && r.png) {
          const vurl = (o.visionUrl || (() => process.env.CZEK_VISION_URL))();
          if (vurl) {
            try { const v = await describe(vurl, r.png, DESIGN_PROMPT + `\n\nThe designer asks: ${q}\nAnswer that explicitly at the end.`); text += `\n\nWhat a vision model (${v.model}) sees:\n${v.text}`; }
            catch (e) { text += `\n\n(vision model failed: ${e.message}; if your model reads images, open the PNG with the read tool)`; }
          } else text += '\n\n(no vision model available; if your model reads images, open the PNG with the read tool)';
        }
        return text;
      } catch (e) {
        return `design ${a} failed: ${e.message}`;
      }
    },
  });
}
