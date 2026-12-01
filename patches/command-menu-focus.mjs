// DSH 0.2.3-alpha.3 only. Stage by default; --apply deploys; --restore rolls back.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import ts from '/usr/local/lib/node_modules/typescript/lib/typescript.js'

export const supportedVersion = '0.2.3-alpha.3'
export const install = '/usr/local/lib/node_modules/@deepseek-ai/dsh'
export const packageName = '@deepseek-ai/dsh-client-ui-conversation'
export const local = fileURLToPath(new URL('./command-menu-focus.local/', import.meta.url))
const packageRoot = path.join(install, 'node_modules', packageName)
const manifestPath = path.join(local, 'deployment.json')
const relatives = ['src/client/skeleton/InputBar.tsx', 'lib/client.js', 'src/client/input/editor/ComposerContentEditable.tsx']
const marker = 'dsh-mobile-lite: command-menu-focus'
export const mobileGate = `typeof document !== 'undefined' && typeof window !== 'undefined' && document.querySelector('style[data-plugin-css="dsh-mobile-lite-styles"]') !== null && window.matchMedia('(max-width: 1023px) and (pointer: coarse)').matches`
export const hash = value => crypto.createHash('sha256').update(value).digest('hex')

// Compare again immediately before each write; the lock below serializes this script only.
export function writeChecked(target, content, expected) {
  if (hash(fs.readFileSync(target)) !== expected) throw new Error(`Target changed before write: ${target}`)
  fs.writeFileSync(target, content)
}

export function parse(text, file) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.JS)
  if (source.parseDiagnostics.length) throw new Error(`Syntax error: ${file}`)
  return source
}

export function findOne(root, predicate) {
  const matches = []
  const visit = node => { if (predicate(node)) matches.push(node); ts.forEachChild(node, visit) }
  visit(root)
  if (matches.length !== 1) throw new Error(`Expected one AST target; found ${matches.length}`)
  return matches[0]
}

export function transformCommandMenu(text, file) {
  if (text.includes(marker)) throw new Error(`Already patched without a matching deployment record: ${file}`)
  const source = parse(text, file)
  const js = file.endsWith('.js')
  const toggle = findOne(source, node => ts.isVariableDeclaration(node) && node.name.getText(source) === 'onToggleCommandMenu')
  const focus = findOne(toggle, node => ts.isIfStatement(node)
    && node.expression.getText(source).replace(/\s/g, '') === 'editor!==null'
    && node.thenStatement.getText(source).includes('focusDraftEditor(editor'))
  if (toggle.initializer.parameters.length !== 0) throw new Error('Unexpected launcher parameters')
  let owner = toggle.parent
  while (owner && !ts.isFunctionLike(owner)) owner = owner.parent
  if (!owner) throw new Error('Launcher function owner not found')
  const gate = findOne(owner, node => ts.isVariableDeclaration(node) && node.name.getText(source) === 'gate')
  if (!ts.isCallExpression(gate.initializer)) throw new Error('Unexpected InputBar ref hook')
  const useRef = gate.initializer.expression.getText(source)
  if (useRef !== (js ? '(0,react.useRef)' : 'useRef')) throw new Error('Unexpected InputBar ref binding')
  const types = js ? '' : ': MouseEvent<HTMLButtonElement>'
  const helpers = `/* ${marker} */
  const commandMenuPointerSpan = ${useRef}${js ? '' : '<{ start: number; end: number } | null>'}(null);
  const onCommandMenuPointerDown = (event${types})${js ? '' : ': void'} => {
    commandMenuPointerSpan.current = null;
    if (event.button !== 0 || !(${mobileGate})) return;
    commandMenuPointerSpan.current = keyboard?.caretSpan() ?? null;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
  };
  `
  const clickPrelude = `const pointerSpan = commandMenuPointerSpan.current;
    commandMenuPointerSpan.current = null;
    const mobilePointer = event.detail !== 0 && (${mobileGate});
    `
  const edits = [
    [toggle.parent.parent.getStart(source), toggle.parent.parent.getStart(source), helpers],
    [toggle.initializer.parameters.pos, toggle.initializer.parameters.end, `event${types}`],
    [toggle.initializer.body.getStart(source) + 1, toggle.initializer.body.getStart(source) + 1, clickPrelude],
    [focus.getStart(source), focus.end,
      'if (mobilePointer) event.currentTarget.focus({ preventScroll: true }); else if (editor !== null) focusDraftEditor(editor, revealSelection);'],
  ]
  const span = findOne(toggle, node => ts.isCallExpression(node) && node.expression.getText(source) === 'keyboard.caretSpan')
  edits.push([span.getStart(source), span.end, 'mobilePointer ? (pointerSpan ?? keyboard.caretSpan()) : keyboard.caretSpan()'])

  const mouseHandler = `e => { if (${mobileGate}) { if (e.button !== 0) return; if (commandMenuPointerSpan.current === null) commandMenuPointerSpan.current = keyboard?.caretSpan() ?? null; e.preventDefault(); e.currentTarget.focus({ preventScroll: true }); } else keepFocus(e) }`
  if (js) {
    const button = findOne(source, node => ts.isObjectLiteralExpression(node)
      && node.properties.some(prop => ts.isPropertyAssignment(prop)
        && prop.name.getText(source) === 'onClick' && prop.initializer.getText(source) === 'onToggleCommandMenu'))
    const down = findOne(button, node => ts.isPropertyAssignment(node) && node.name.getText(source) === 'onMouseDown')
    if (down.initializer.getText(source) !== 'keepFocus') throw new Error('Unexpected launcher mousedown')
    edits.push([down.getStart(source), down.getStart(source), 'onPointerDown:onCommandMenuPointerDown,onPointerCancel:()=>{commandMenuPointerSpan.current=null},'])
    edits.push([down.initializer.getStart(source), down.initializer.end, mouseHandler])
  } else {
    const button = findOne(source, node => ts.isJsxOpeningElement(node) && node.tagName.getText(source) === 'button'
      && node.attributes.properties.some(attr => ts.isJsxAttribute(attr)
        && attr.name.getText(source) === 'onClick' && attr.initializer?.getText(source) === '{onToggleCommandMenu}'))
    const down = findOne(button, node => ts.isJsxAttribute(node) && node.name.getText(source) === 'onMouseDown')
    if (down.initializer?.getText(source) !== '{keepFocus}') throw new Error('Unexpected launcher mousedown')
    edits.push([down.getStart(source), down.getStart(source), 'onPointerDown={onCommandMenuPointerDown}\n                onPointerCancel={() => { commandMenuPointerSpan.current = null }}\n                '])
    edits.push([down.initializer.getStart(source), down.initializer.end, `{${mouseHandler}}`])
  }

  let result = text
  let previousStart = text.length
  for (const [start, end, replacement] of edits.sort((a, b) => b[0] - a[0])) {
    if (end > previousStart) throw new Error('Overlapping patch edits')
    result = result.slice(0, start) + replacement + result.slice(end)
    previousStart = start
  }
  parse(result, file)
  return result
}

// setRootElement synchronously reconciles a retained selection, outside normal
// editor.update transforms. Suppress that one reconciliation through the public
// editability API; never clear the model selection or change focus()/keymaps.
export function transformRootBinding(text, file) {
  const rootMarker = 'dsh-mobile-lite: editor-root-focus'
  if (text.includes(rootMarker)) throw new Error(`Already patched root binding: ${file}`)
  const source = parse(text, file)
  const owner = findOne(source, node => ts.isFunctionDeclaration(node)
    && node.name?.getText(source) === 'ComposerContentEditable')
  const bind = findOne(owner, node => ts.isCallExpression(node)
    && node.expression.getText(source) === 'editor.setRootElement'
    && node.arguments.length === 1 && node.arguments[0].getText(source) === 'el')
  const effect = bind.parent.parent
  if (!ts.isBlock(effect) || !ts.isArrowFunction(effect.parent)
    || effect.statements.length !== 4) throw new Error('Unexpected root binding lifecycle')
  const expected = '{const el = ref.current; if (editor === null || el === null) return; editor.setRootElement(el); return () => { editor.setRootElement(null) }}'
  const normalize = value => value.replace(/[\s;]/g, '')
  if (normalize(effect.getText(source)) !== normalize(expected)) {
    throw new Error('Root binding changed; refusing to replace lifecycle')
  }
  const replacement = `{
    /* ${rootMarker} */
    const el = ref.current;
    if (editor === null || el === null) return;
    if (${mobileGate}) {
      // The resident div can still belong to the previous Session's focus.
      if (el.ownerDocument.activeElement === el) el.blur();
      const wasEditable = editor.isEditable();
      editor.setEditable(false);
      try { editor.setRootElement(el); }
      finally { editor.setEditable(wasEditable); }
    } else {
      editor.setRootElement(el);
    }
    return () => {
      if ((${mobileGate}) && el.ownerDocument.activeElement === el) el.blur();
      editor.setRootElement(null);
    };
  }`
  const result = text.slice(0, effect.getStart(source)) + replacement + text.slice(effect.end)
  parse(result, file)
  return result
}

export function transform(text, file) {
  if (file.endsWith('ComposerContentEditable.tsx')) return transformRootBinding(text, file)
  const result = transformCommandMenu(text, file)
  return file.endsWith('.js') ? transformRootBinding(result, file) : result
}

function checkVersion() {
  for (const [root, name] of [[install, '@deepseek-ai/dsh'], [packageRoot, packageName]]) {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    if (pkg.name !== name || pkg.version !== supportedVersion) {
      throw new Error(`Requires ${name}@${supportedVersion}; found ${pkg.name}@${pkg.version}`)
    }
  }
}

function readManifest() {
  if (!fs.existsSync(manifestPath)) return null
  const record = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (record.version !== supportedVersion || record.install !== install
    || record.files?.length !== relatives.length
    || !relatives.every((relative, i) => record.files[i].relative === relative)) {
    throw new Error('Deployment record does not match this patch')
  }
  return record
}

export function buildPlan() {
  checkVersion()
  const record = readManifest()
  return relatives.map((relative, i) => {
    const target = path.join(packageRoot, relative)
    const original = record ? fs.readFileSync(path.join(local, 'originals', relative), 'utf8') : fs.readFileSync(target, 'utf8')
    const result = transform(original, relative)
    if (record && (hash(original) !== record.files[i].before || hash(result) !== record.files[i].after)) {
      throw new Error(`Backup or patch changed since deployment: ${relative}`)
    }
    return { relative, target, original, result }
  })
}

export function run(mode) {
  fs.mkdirSync(local, { recursive: true })
  const lockPath = path.join(local, '.deployment.lock')
  const lock = fs.openSync(lockPath, 'wx')
  try {
    return runLocked(mode)
  } finally {
    fs.closeSync(lock)
    fs.unlinkSync(lockPath)
  }
}

function runLocked(mode) {
  if (![undefined, '--apply', '--restore'].includes(mode)) throw new Error('Use no arguments, --apply, or --restore')
  checkVersion()
  const record = readManifest()
  if (mode === '--restore') {
    if (!record) throw new Error('No deployment record to restore')
    const originals = record.files.map(entry => {
      const target = path.join(packageRoot, entry.relative)
      const current = hash(fs.readFileSync(target))
      const original = fs.readFileSync(path.join(local, 'originals', entry.relative))
      if (![entry.before, entry.after].includes(current) || hash(original) !== entry.before) {
        throw new Error(`Refusing to overwrite a changed target or backup: ${entry.relative}`)
      }
      return { target, original, expected: current }
    })
    for (const { target, original, expected } of originals) writeChecked(target, original, expected)
    fs.writeFileSync(manifestPath, JSON.stringify({ ...record, state: 'restored' }, null, 2) + '\n')
    console.log('Restored exact originals; reload the mobile plugin and refresh the existing page.')
    return
  }

  const plans = buildPlan()
  // Check every target before any deployment write. Never overwrite unrelated edits.
  for (const plan of plans) {
    const current = hash(fs.readFileSync(plan.target))
    if (current !== hash(plan.original) && (!record || current !== hash(plan.result))) {
      throw new Error(`Target changed since deployment: ${plan.relative}`)
    }
    plan.expected = current
  }
  for (const plan of plans) {
    const staged = path.join(local, 'staged', plan.relative)
    fs.mkdirSync(path.dirname(staged), { recursive: true })
    fs.writeFileSync(staged, plan.result)
  }
  if (mode !== '--apply') {
    console.log(`Staged ${plans.length} files. Installed DSH files unchanged.`)
    return
  }
  if (record && plans.every(plan => hash(fs.readFileSync(plan.target)) === hash(plan.result))) {
    console.log('Already applied; no installed files changed.')
    return
  }
  if (!record) {
    for (const plan of plans) {
      const backup = path.join(local, 'originals', plan.relative)
      fs.mkdirSync(path.dirname(backup), { recursive: true })
      if (fs.existsSync(backup) && hash(fs.readFileSync(backup)) !== hash(plan.original)) {
        throw new Error(`Existing backup differs: ${plan.relative}`)
      }
      fs.writeFileSync(backup, plan.original)
    }
  }
  const manifest = {
    version: supportedVersion, install, createdAt: record?.createdAt ?? new Date().toISOString(), state: 'prepared',
    files: plans.map(plan => ({ relative: plan.relative, before: hash(plan.original), after: hash(plan.result) })),
  }
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  for (const plan of plans) writeChecked(plan.target, plan.result, plan.expected)
  fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, state: 'applied' }, null, 2) + '\n')
  console.log(`Applied ${plans.length} files. Reload the mobile plugin to publish the bundle, then refresh the existing page.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run(process.argv[2])
