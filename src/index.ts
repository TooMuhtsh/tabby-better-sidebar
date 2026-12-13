import { NgModule } from '@angular/core'
import { CommonModule } from '@angular/common'
import { FormsModule } from '@angular/forms'
import { DragDropModule } from '@angular/cdk/drag-drop'
import TabbyCoreModule, { CommandProvider, ConfigProvider, HotkeyProvider } from 'tabby-core'
import { SettingsTabProvider } from 'tabby-settings'

import { SidebarPlusTreeComponent } from './components/sidebarTree.component'
import { SidebarPlusSftpComponent } from './components/sftpPanel.component'
import { SidebarPlusSftpBrowserComponent } from './components/sftpBrowser.component'
import { ConfirmModalComponent } from './components/confirmModal.component'
import { SftpConflictModalComponent } from './components/sftpConflictModal.component'
import { SnippetsModalComponent } from './components/snippetsModal.component'
import { NoteModalComponent } from './components/noteModal.component'
import { TagsModalComponent } from './components/tagsModal.component'
import { PasteGroupModalComponent } from './components/pasteGroupModal.component'
import { FolderTransferModalComponent } from './components/folderTransferModal.component'
import { TunnelsModalComponent } from './components/tunnelsModal.component'
import { IconPickerModalComponent } from './components/iconPickerModal.component'
import { SidebarPlusHostPanelComponent } from './components/hostPanel.component'
import { SidebarPlusSettingsTabComponent } from './components/settingsTab.component'
import { SidebarPlusTransfersComponent } from './components/transfers.component'
import { SidebarPlusSftpDockComponent } from './components/sftpDock.component'
import { SidebarPlusGroupedTabsComponent } from './components/groupedTabs.component'
import { SidebarPlusConfigProvider } from './configProvider'
import { SidebarPlusSettingsTabProvider } from './settings'
import { SidebarPlusMountService } from './mount.service'
import { SidebarPlusHotkeyProvider, SidebarPlusHotkeyService } from './hotkeys'
import { SidebarPlusToolbarCommandProvider } from './toolbar'
import { SidebarPlusTempFilesService } from './tempFiles.service'
import { SidebarPlusI18nService } from './i18n'
import { BetterPanelContribution, SIDEBAR_PANEL_TOKEN } from './betterPanel'

/**
 * This plugin's entry in the shared "Better Tabby" settings tab (see
 * betterPanel.ts). Defined here and not in betterPanel.ts, which must stay
 * free of component imports.
 */
const SIDEBAR_PANEL_CONTRIBUTION: BetterPanelContribution = {
    id: 'sidebar',
    title: 'Better Sidebar',
    hostWeight: 10,
    componentType: SidebarPlusSettingsTabComponent,
}

@NgModule({
    imports: [
        CommonModule,
        FormsModule,
        DragDropModule,
        TabbyCoreModule,
    ],
    providers: [
        { provide: ConfigProvider, useClass: SidebarPlusConfigProvider, multi: true },
        { provide: SettingsTabProvider, useClass: SidebarPlusSettingsTabProvider, multi: true },
        { provide: HotkeyProvider, useClass: SidebarPlusHotkeyProvider, multi: true },
        { provide: CommandProvider, useClass: SidebarPlusToolbarCommandProvider, multi: true },
        { provide: SIDEBAR_PANEL_TOKEN, useValue: SIDEBAR_PANEL_CONTRIBUTION },
    ],
    declarations: [
        SidebarPlusTreeComponent,
        SidebarPlusSftpComponent,
        SidebarPlusSftpBrowserComponent,
        ConfirmModalComponent,
        SftpConflictModalComponent,
        SnippetsModalComponent,
        NoteModalComponent,
        TagsModalComponent,
        PasteGroupModalComponent,
        FolderTransferModalComponent,
        TunnelsModalComponent,
        IconPickerModalComponent,
        SidebarPlusHostPanelComponent,
        SidebarPlusSettingsTabComponent,
        SidebarPlusTransfersComponent,
        SidebarPlusSftpDockComponent,
        SidebarPlusGroupedTabsComponent,
    ],
})
export default class SidebarPlusModule {
    // These services are injected only to be instantiated: Angular never
    // constructs a `providedIn: 'root'` service nobody asks for, and each one
    // does its work from its constructor — mounting the sidebar, subscribing to
    // the hotkey stream, purging what earlier runs left in the temp directory.
    //
    // The last one is why this list matters: it was reached only through the
    // SFTP panel at first, so its startup purge ran when the panel was opened,
    // which is exactly never for a session that leaves stale copies behind.
    constructor (
        mount: SidebarPlusMountService,
        hotkeys: SidebarPlusHotkeyService,
        temp: SidebarPlusTempFilesService,
        i18n: SidebarPlusI18nService,
    ) {
        void mount
        void hotkeys
        void temp
        // Subscription only — nothing that can block Tabby's startup path.
        i18n.install()
    }
}
