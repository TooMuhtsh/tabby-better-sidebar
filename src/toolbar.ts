import { Injectable, NgZone } from '@angular/core'
import { Command, CommandLocation, CommandProvider } from 'tabby-core'
import { TOGGLE_SIDEBAR_HOTKEY_NAME } from './hotkeys'
import { SidebarPlusI18nService } from './i18n'
import { SidebarPlusVisibilityService } from './visibility.service'

/** 工具栏独立于侧栏，收起后仍可通过同一个按钮展开。 */
@Injectable()
export class SidebarPlusToolbarCommandProvider extends CommandProvider {
    constructor (
        private visibility: SidebarPlusVisibilityService,
        private i18n: SidebarPlusI18nService,
        private zone: NgZone,
    ) {
        super()
    }

    async provide (): Promise<Command[]> {
        // Tabby 只在初始化时收集工具栏按钮，显隐交由挂载状态对应的 CSS 控制。
        return [{
            id: 'sidebar-plus-toggle-sidebar',
            label: this.i18n.t(TOGGLE_SIDEBAR_HOTKEY_NAME),
            locations: [CommandLocation.LeftToolbar],
            icon: `<svg class="sidebar-plus-toggle-icon" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
                <rect x="3" y="4" width="18" height="16" rx="2"/>
                <g class="sidebar-plus-icon-panel">
                    <rect class="sidebar-plus-icon-pane" x="4" y="5" width="5" height="14" rx="1"/>
                </g>
                <path d="M9 4v16"/>
            </svg>`,
            weight: -10,
            run: async () => {
                if (document.querySelector('sidebar-plus-tree')) {
                    this.zone.run(() => this.visibility.toggle())
                }
            },
        }]
    }
}
