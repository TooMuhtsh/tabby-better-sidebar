# Better Sidebar toolbar toggle

## User-visible behavior

Add one panel icon to Tabby's right-hand tab bar, near Settings, with the tooltip “Show or hide the sidebar (Better Sidebar)”. The icon stays visible whether the sidebar is shown or hidden. Clicking it toggles the sidebar. The existing keyboard shortcut remains unchanged and toggles the same state.

The button controls visibility only. It does not enable a disabled Better Sidebar, change the active tab, or close sessions. Hiding the sidebar leaves it mounted, preserving its filter, selection, and open SFTP view. When Better Sidebar is disabled in its own settings, the click does nothing.

## Integration

Register a Tabby command with the right-toolbar location and a stable ID. A command lets the plugin specify the toolbar location without also adding a button to Tabby's Start Page. Use Tabby's built-in button rendering and reuse the existing translated shortcut label. Do not insert elements into Tabby's tab-bar DOM.

The command delegates to the existing sidebar visibility service after checking the plugin's enabled setting. No separate visibility state, settings schema, or new dependency.

## Verification

Build the plugin and test the command's placement and enabled-setting guard. In a Tabby renderer that has loaded the new build, check that clicking hides the sidebar without removing the icon, and that the shortcut and button can each restore what the other hid. With Better Sidebar disabled, check that the button does not enable it. Do not restart the current Tabby window or interrupt open sessions to run these checks.
