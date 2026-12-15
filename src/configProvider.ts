import { ConfigProvider, Platform } from 'tabby-core'

export interface SidebarWorkspace {
    id: string
    name: string
    // Same picker as a profile/group (contextMenuMode = 'icon' in
    // sidebarTree.component.ts), pointed at contextMenuWorkspace instead —
    // absent (not a default string) until the user picks one, exactly like
    // a profile/group's own optional `icon`.
    icon?: string
    // Same picker as a profile/group's own optional `color` (contextMenuMode
    // = 'workspaceColor' in sidebarTree.component.ts, gated to the workspace
    // tab's own menu rather than shared with the profile/group one — see
    // openWorkspaceColorPicker()). Absent until chosen, exactly like `icon`
    // above. Consumed two ways: launchProfile() injects it into a *clone* of
    // any profile launched while this workspace is active and the profile
    // carries no color of its own (never the live profile — piège #12), and
    // the workspace tab itself renders a small dot next to its name when set.
    color?: string
    // Exclusion lists, not inclusion lists: a profile/group created after a
    // workspace exists must stay visible by default in every workspace
    // (matches the roadmap's "masquer = décocher" framing — hiding is an
    // explicit action, not an opt-in). The "Tous" workspace is virtual (not
    // stored here at all) and is exactly the zero-exclusions case.
    hiddenProfileIds: string[]
    hiddenGroupIds: string[]
    favorites: string[]
    favoriteGroups: string[]
    // Sibling order is independent per workspace (user request, 2026-07-28)
    // — same shape/semantics as the top-level sidebarPlus.groupOrder below,
    // just scoped to this workspace. A group/profile absent from these maps
    // falls back to the "Tous" order (native weight for profiles, the
    // top-level groupOrder for groups) until the user reorders it here.
    groupOrder: Record<string, string[]>
    profileOrder: Record<string, string[]>
}

/**
 * One command of the library, written into a session from the context menu.
 *
 * A snippet is defined *once* and attached wherever it is useful — it does not
 * belong to the profile it was written from. Two consequences worth knowing
 * before touching this: fixing a command fixes it everywhere it is attached,
 * and detaching it from one profile leaves it available to every other. Which
 * of the two a gesture means is spelled out in the popup, because nothing in
 * the data can tell them apart.
 */
export interface SidebarSnippet {
    /** Stable across renames — an attachment points at this, never at a name or a position. */
    id: string
    /** What the menu shows. */
    name: string
    /** What is written into the terminal. */
    command: string
}

/**
 * How snippets behave on one profile or one folder.
 *
 * Both fields are tri-state on purpose: `undefined` means "inherit", which is
 * what lets the same setting be answered at whatever level of the tree the
 * user actually thinks about it — once on a "Prod" folder, or profile by
 * profile where one server is the exception. Resolution walks profile →
 * nearest folder → up to the root, and the first defined value wins; nothing
 * defined anywhere means `false`, so a fresh install neither launches sessions
 * nor runs anything on its own.
 *
 * Keyed by profile id *and* group id in one map: the resolution above walks
 * both kinds in the same pass, and splitting them would mean keeping two maps
 * in step through re-parenting and deletion for no gain.
 */
/**
 * How snippets behave, answered per profile/folder — and, within one of them,
 * per snippet.
 *
 * Two levels because the question is asked twice over: a profile may want most
 * of its snippets to run outright and one of them never to, which a single
 * answer per profile cannot express. Resolution therefore asks, at each link of
 * the chain, the snippet-specific answer first and the item's general one
 * second, before moving up to the folder above.
 */
export interface SidebarSnippetSettings {
    /** Open the session when the profile has none, instead of refusing to send. */
    autoLaunch?: boolean
    /** Send the trailing newline — i.e. run the command — instead of only typing it in. */
    execute?: boolean
    /**
     * Milliseconds to wait after an *automatic* launch before writing, 0 for
     * none. Never applied to a session that was already open: there is nothing
     * to wait for there.
     *
     * A blunt instrument, and knowingly so — SSH offers no "the shell is ready"
     * signal, so the alternative to a delay is guessing. It exists because the
     * guess is wrong on exactly the servers one does not administer: a long
     * MOTD swallows the command. Per profile and per folder like the two above,
     * because slowness is a property of a given server, not of the plugin.
     */
    launchDelayMs?: number
}

export class SidebarPlusConfigProvider extends ConfigProvider {
    // Tabby names the Option key '⌥' on macOS (altKeyName in tabby-core), so
    // the 'Alt-B' below never matches a keystroke there. Merged over
    // `defaults` by Tabby, arrays replaced whole.
    platformDefaults = {
        [Platform.macOS]: {
            hotkeys: {
                'sidebar-plus-toggle-sidebar': ['⌥-B'],
            },
        },
    }

    defaults = {
        // Outside `sidebarPlus` on purpose: Tabby merges every provider's
        // defaults into one store, and hotkey bindings live in its own
        // top-level namespace. A HotkeyProvider without a matching default
        // here would show up in the settings with no binding at all.
        hotkeys: {
            'sidebar-plus-insert-newline': ['Ctrl-Enter'],
            // Free on Windows and Linux: Tabby binds the terminal's own search
            // to Ctrl-Shift-F there, and only macOS uses ⌘-F for it — which is
            // a different chord from this one anyway.
            'sidebar-plus-focus-filter': ['Ctrl-F'],
            // Not Ctrl-B, the binding asked for in #12: a chord Tabby
            // recognizes never reaches the terminal, and Ctrl-B is tmux's
            // prefix. Alt-B costs readline's "back one word", which has
            // Ctrl-Left as a stand-in.
            'sidebar-plus-toggle-sidebar': ['Alt-B'],
        },
        sidebarPlus: {
            enabled: true,
            favorites: [] as string[],
            favoriteGroups: [] as string[],
            recentIcons: [] as string[],
            // Pinned icons, deliberately separate from recentIcons: that list
            // is a usage trail and evicts its oldest entry once full, so an
            // icon the user wants permanently at hand cannot live there.
            favoriteIcons: [] as string[],
            groupOrder: {} as Record<string, string[]>,
            // Ids of the optional SFTP browser columns, in display order —
            // the name column is always shown and never listed here. See
            // SidebarPlusSftpBrowserComponent.AVAILABLE_COLUMNS for the ids.
            sftpColumns: ['size', 'date', 'mode'] as string[],
            // Editor a double-clicked remote file opens in — never the OS
            // association, which would *run* an executable instead of editing
            // it. Empty until the first double-click asks for one (or the
            // settings tab sets it). Prefixed like its SFTP siblings above.
            sftpEditorPath: '',
            // Which button of the SFTP delete confirmation holds the focus,
            // i.e. what `Entrée` triggers. Defaults to the non-destructive
            // answer: a confirmation whose default is "yes" deletes on a reflex
            // Entrée, and this one has no undo. 'confirm' is opt-in, from the
            // settings tab, and makes Suppr puis Entrée a single gesture.
            sftpDeleteDefaultButton: 'cancel' as 'confirm'|'cancel',
            // Whether a directory can be dragged out to the OS. Off by
            // default: `startDrag()` needs the whole tree on disk first, so the
            // gesture appears to do nothing while it downloads — with no
            // progress and no way to cancel. Files are always draggable.
            sftpDragOutFolders: false,
            // Copy, cut and paste of files in the SFTP browser (keyboard and
            // context menus), Enter and Backspace navigation, and the paste of
            // files copied in the file manager of the system. Off by default, because
            // once on, a click in the panel takes the keyboard away from the
            // terminal, which an existing user must not discover by surprise.
            sftpClipboard: false,
            // Seconds between two automatic reloads of the SFTP listing, 0 to
            // disable. Off by default: SFTP has no change notification, so a
            // refresh is a full readdir, which is not free on a large
            // directory.
            sftpAutoRefreshSeconds: 0,
            // Whether the sidebar leaves the SFTP view for the profile tree on
            // its own once no SSH tab anywhere in the app — splits included —
            // still holds a live session, including from the panel's waiting
            // placeholder (no tab bound at all). On by default: a stale SFTP
            // view with nothing left to browse is not a state worth defending
            // as a user choice. See SidebarPlusSftpComponent.sync() for the
            // trigger itself, and the grace period it deliberately does not
            // shortcut.
            sftpAutoReturnToProfiles: true,
            // Seconds between two latency probes of each live SSH session, 0 to
            // disable. Off by default, like the SFTP auto-refresh above and for
            // a comparable reason: a probe is a real request sent to a real
            // server, so it is opt-in rather than something the plugin starts
            // doing on its own. See ping.service.ts for what is measured.
            pingIntervalSeconds: 0,
            // Display toggles of the SFTP browser's header menu.
            sftpFoldersFirst: true,
            sftpShowHidden: true,
            sftpColumnBorders: true,
            sftpZebra: true,
            // Favorite remote folders of the SFTP browser, keyed by profile
            // id: a path means nothing outside the server it lives on. The
            // whole record is copied and reassigned on every change — a
            // nested object mutated in place does not persist (piège #23).
            sftpFavorites: {} as Record<string, string[]>,
            // Sort order of the SFTP listing: which column, and which way.
            // Two flat keys rather than one `{ key, descending }` object —
            // a nested object mutated in place does not persist (piège #23).
            // Name ascending by default, i.e. what the listing always did
            // before sorting became a choice. See sortBy() in the browser for
            // the per-column default direction on the first click.
            sftpSortKey: 'name' as 'name'|'date'|'size',
            sftpSortDescending: false,
            // How the date column and the row tooltip write a date: 'locale'
            // follows Tabby's language (what the panel always did), 'dmy' is
            // 08/10/2026 and 'iso' 2026-10-08 whatever the language. Display
            // only — sorting reads the timestamp. See src/sftpDate.ts.
            sftpDateFormat: 'locale' as 'locale'|'dmy'|'iso',
            // Where the SFTP view lives. 'sidebar' puts it in place of the
            // profile tree, as it always did. 'right' puts it in a full-height
            // column docked on the right of the window (sftpDock.component.ts),
            // the profile tree staying in the sidebar. 'sidebar' by default,
            // so nothing changes for an existing configuration. See
            // sftpView.service.ts.
            sftpPlacement: 'sidebar' as 'sidebar'|'right',
            // Hides Tabby's own transfers button and dropdown from the tab bar,
            // the plugin's own panel showing the same transfers and more. On by
            // default: left visible, the native dropdown *opens by itself* on
            // every transfer, so keeping both means a popup covering the tabs on
            // top of a panel that already says it. Untick to get it back.
            hideNativeTransfersMenu: true,
            // Takes the profiles Tabby generates from ~/.ssh/config out of the
            // tree and the search, and their folder with them. They stay in
            // the recent profiles and the active sessions. Off by default.
            // Independent of Tabby's own terminal.showBuiltinProfiles, which
            // the sidebar only applies to the "Built-in" folder. Taken from
            // the fork of miller806, where it was on by default.
            hideImportedSsh: false,
            // Per-block switches. All default to true: these blocks are what
            // was asked for and built, so defaulting them off would make
            // delivered features vanish on a plugin update.
            //
            // The contract is "off means gone, not merely hidden": each of
            // these also stops what feeds the block — the 2s scan skips the
            // work, the latency probe stops sending, the transfers registry
            // stops polling and unsubscribes. A switch that only hid the view
            // would tidy the screen while keeping the cost, which is the one
            // thing it must not do. See the components for where each one is
            // read; SidebarPlusTreeComponent has the getters that combine them
            // with what the host can still carry (hostCompat.ts).
            //
            // Flat keys rather than a `blocks: {...}` object on purpose:
            // mutating a nested property of sidebarPlus without reassigning it
            // never persists (piège #23), and every key must be declared here
            // to survive a restart at all (piège #16).
            showActiveSessions: true,
            // Where the active sessions block sits. 'top' is the layout the
            // plugin always had, so it stays the default. 'bottom' moves the
            // block under the profiles (or under the SFTP panel), right above
            // the footer. Taken from the fork of miller806.
            activeSessionsPosition: 'top' as 'top'|'bottom',
            // The MRU trail itself lives in localStorage
            // (sidebarPlusRecentProfiles — see SidebarPlusTreeComponent), not
            // here: it is per-machine usage, the same reasoning as
            // sidebarPlusActiveWorkspace (ROADMAP #historique-profils —
            // switching machines should not carry "what I last opened" along
            // with it). This key only gates the block, like its siblings —
            // off means the launch trail stops being recorded too, not just
            // hidden (piège du switch de bloc, see below).
            //
            // OFF by default, unlike its block siblings (user call, 2026-08-08):
            // the first cut is a bare relaunch ramp, and the user wants it out
            // of the way until a later pass makes it earn its place. Turning it
            // on starts recording; the block appears once something is on it.
            showRecentProfiles: false,
            showTunnels: true,
            showSftp: true,
            showTransfers: true,
            showWorkspaces: true,
            // How `.workspace-bar` itself is shown once showWorkspaces is on:
            // 'tabs' is the original flex-wrap strip (wraps onto more rows as
            // workspaces pile up); 'dropdown' swaps it for a single-line
            // "active workspace + chevron" trigger that opens the full list as
            // a popup instead — see workspaceSelectorMode in
            // sidebarTree.component.ts and its radio in the settings tab.
            //
            // A deliberate, explicit choice rather than an auto-detected one:
            // an earlier version switched modes on its own past a measured
            // width (ResizeObserver-driven), and was rejected in testing
            // (2026-08-07) for picking the layout out from under the user
            // mid-session instead of letting them choose it once.
            workspaceSelectorMode: 'tabs' as 'tabs'|'dropdown',
            showFilter: true,
            // Keyboard launch from the search (#15). Shift+Enter opens the
            // result in a new pane of the active tab, on this side ('r', 'l',
            // 't' or 'b', Tabby's SplitDirection). The search stays after a
            // launch unless told otherwise, to open several in a row.
            searchSplitSide: 'r' as 'r'|'l'|'t'|'b',
            searchClearOnLaunch: false,
            // Approximate matching, letters in order even far apart (#19).
            // Off by default: "prod" finding "pve-replication-node" read as
            // broken. Off means a plain case-insensitive substring test.
            searchFuzzy: false,
            // The "Actifs" tab (#8). Independent of showWorkspaces on purpose:
            // it narrows the selected workspace, and with the workspaces off
            // that is simply everything.
            showActiveToggle: true,
            // Long names wrap onto two lines instead of being cut (#10). Off by
            // default: rows of uneven height are a change of look nobody asked
            // for until they do.
            wrapNames: false,
            // With wrapNames on, no line limit instead of two (#18): the
            // whole name, however long. A second key rather than a third
            // value of wrapNames, so a config written before keeps its choice.
            wrapNamesUnlimited: false,
            // Shorter profile and folder rows with a narrower indent, icons
            // kept. Off by default, a change of look like wrapNames. Works
            // with wrapNames on. Taken from the fork of miller806.
            compactRows: false,
            // Éteints, les deux retirent leur entrée du menu contextuel et ce
            // qu'ils posent sur les lignes — sans toucher à ce qui est stocké :
            // la bibliothèque, les rattachements et les notes attendent d'être
            // rallumés. `showSnippets` retire aussi l'onglet de la bibliothèque
            // des réglages, et le contrôle des variables au lancement d'une
            // session ; `showNotes` retire les pastilles et cesse de chercher
            // dans les notes.
            showSnippets: true,
            showNotes: true,
            // Tags on profiles, shown as pills after the name and searched by
            // the filter. Off by default, unlike the notes above, because the
            // pills change the look of every tagged row. Switched off, the
            // menu entry, the pills and the search in tags go away, and
            // `profileTags` stays as it is.
            showTags: false,
            // The snippet library: every command the user has written, once
            // each, independent of where it is used. Nothing here is keyed by a
            // profile or group id, so none of it has to be migrated or
            // collected when the tree changes shape.
            snippetLibrary: [] as SidebarSnippet[],
            // Which library snippets each profile/folder offers, by id — a
            // profile shows its own attachments plus everything inherited from
            // the folders above it. Order is the order they appear in the menu.
            //
            // Keyed by id like favorites and groupOrder, with the same duty
            // attached: migrateWorkspaceGroupId() carries these over when a
            // folder is re-parented and forgetDeletedId() drops them on
            // deletion, or a folder loses its snippets the next time it is
            // dragged (piège #62). Only the *attachments* are at stake — the
            // commands themselves survive in the library either way, which is
            // precisely the point of keeping them apart.
            snippetAttachments: {} as Record<string, string[]>,
            // Per profile/folder: the answer for all its snippets at once.
            snippetSettings: {} as Record<string, SidebarSnippetSettings>,
            // Per profile/folder *and* per snippet: what one command does
            // differently from the others on that very item. Beats the map
            // above at the same link of the chain.
            snippetOverrides: {} as Record<string, Record<string, SidebarSnippetSettings>>,
            // Values a snippet is expanded with, per profile/folder *and* per
            // snippet: `{{logdir}}` written once in the library, answered
            // differently by each server.
            //
            // Keyed by snippet as well as by owner because the same name means
            // different things to different commands — one snippet's `{{path}}`
            // is a log directory, another's is a deployment root, and a single
            // answer per profile would force them to agree. The cost is
            // assumed: a name shared by three snippets is answered three times.
            snippetVariables: {} as Record<string, Record<string, Record<string, string>>>,
            // Inherited snippets switched off on one profile: still attached to
            // the folder, simply not offered here. The alternative — detaching
            // — is not available on an inherited snippet, since the attachment
            // belongs to the folder and removing it would take the snippet from
            // every other profile of that folder.
            snippetMuted: {} as Record<string, string[]>,
            // Free-text memo per profile or folder — restart commands, ticket
            // numbers, whatever has to be at hand when the session opens.
            // Deliberately *not* inherited, unlike everything else keyed this
            // way: a folder's note repeated on each of its twelve profiles
            // would be noise rather than a reminder.
            profileNotes: {} as Record<string, string>,
            // Short labels per profile, by profile id. Profiles only, never
            // folders. Like the notes, forgetDeletedId() drops them on
            // deletion and duplicateProfile() copies them. They also travel
            // in a shared folder, see groupShare.ts.
            profileTags: {} as Record<string, string[]>,
            // favorites/favoriteGroups above double as the "Tous" workspace's
            // own favorites (no migration needed — they're already live in
            // the user's config.yaml). Each entry here carries its own.
            workspaces: [] as SidebarWorkspace[],
        },
    }
}
