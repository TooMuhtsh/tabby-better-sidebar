import { Injectable } from '@angular/core'
import { Command, CommandLocation, CommandProvider, ConfigService } from 'tabby-core'
import { TOGGLE_SIDEBAR_HOTKEY, TOGGLE_SIDEBAR_HOTKEY_NAME } from './hotkeys'
import { SidebarPlusI18nService } from './i18n'
import { SidebarPlusVisibilityService } from './visibility.service'

const PANEL_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>'

@Injectable()
export class SidebarPlusCommandProvider extends CommandProvider {
    constructor (
        private config: ConfigService,
        private i18n: SidebarPlusI18nService,
        private visibility: SidebarPlusVisibilityService,
    ) {
        super()
    }

    async provide (): Promise<Command[]> {
        return [{
            id: TOGGLE_SIDEBAR_HOTKEY,
            label: this.i18n.t(TOGGLE_SIDEBAR_HOTKEY_NAME),
            icon: PANEL_ICON,
            locations: [CommandLocation.RightToolbar],
            weight: 9, // Settings has weight 10.
            run: async () => {
                if (this.config.store.sidebarPlus?.enabled ?? true) {
                    this.visibility.toggle()
                }
            },
        }]
    }
}
