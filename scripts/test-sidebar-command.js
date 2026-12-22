const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { Subject } = require('rxjs')

const tabbyCore = {
    CommandProvider: class {},
    CommandLocation: { RightToolbar: 'right-toolbar' },
    HotkeyProvider: class {},
}

function load (file, modules) {
    const exports = {}
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8')
    const js = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText
    vm.runInNewContext(js, {
        exports,
        window: modules.window,
        require: name => {
            assert.ok(name in modules, `Unexpected import: ${name}`)
            return modules[name]
        },
    })
    return exports
}

async function setup (initialHidden = false) {
    const localStorage = { sidebarPlusHidden: initialHidden ? '1' : '0' }
    const modules = {
        '@angular/core': { Injectable: () => target => target },
        'tabby-core': tabbyCore,
        'tabby-terminal': {},
        rxjs: { Subject },
        window: { localStorage },
    }
    modules['./hotkeys'] = load('hotkeys.ts', modules)
    modules['./visibility.service'] = load('visibility.service.ts', modules)
    const { SidebarPlusCommandProvider } = load('sidebarCommandProvider.ts', modules)
    const visibility = new modules['./visibility.service'].SidebarPlusVisibilityService()
    const config = { store: { sidebarPlus: { enabled: true } } }
    const provider = new SidebarPlusCommandProvider(config, { t: label => `Translated: ${label}` }, visibility)
    const commands = await provider.provide()
    assert.equal(commands.length, 1)
    return { command: commands[0], config, localStorage, visibility }
}

test('one translated panel icon is contributed to the right toolbar only', async () => {
    const { command } = await setup(true)
    assert.equal(command.id, 'sidebar-plus-toggle-sidebar')
    assert.equal(command.label, 'Translated: Show or hide the sidebar (Better Sidebar)')
    assert.deepEqual(Array.from(command.locations), ['right-toolbar'])
    assert.match(command.icon, /^<svg\b/)
})

test('the button shares the visibility service used by the hotkey', async () => {
    const { command, localStorage, visibility } = await setup()
    const changes = []
    visibility.changed.subscribe(hidden => changes.push(hidden))

    await command.run()
    assert.equal(visibility.hidden, true)
    assert.equal(localStorage.sidebarPlusHidden, '1')
    visibility.toggle()
    assert.equal(visibility.hidden, false)

    visibility.toggle()
    await command.run()
    assert.equal(visibility.hidden, false)
    assert.equal(localStorage.sidebarPlusHidden, '0')
    assert.deepEqual(changes, [true, false, true, false])
})

test('an existing button keeps the sidebar untouched while the plugin is disabled', async () => {
    const { command, config, localStorage, visibility } = await setup(true)
    config.store.sidebarPlus.enabled = false
    await command.run()
    assert.equal(visibility.hidden, true)
    assert.equal(localStorage.sidebarPlusHidden, '1')
    assert.equal(config.store.sidebarPlus.enabled, false)

    config.store.sidebarPlus.enabled = true
    await command.run()
    assert.equal(visibility.hidden, false)
})
