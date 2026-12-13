import './groupedTabs.component.scss'
import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop'
import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    ElementRef,
    Inject,
    OnDestroy,
    OnInit,
    Optional,
} from '@angular/core'
import { Subscription } from 'rxjs'
import {
    AppService,
    BaseTabComponent,
    ConfigService,
    MenuItemOptions,
    PartialProfileGroup,
    PlatformService,
    ProfileGroup,
    ProfilesService,
    SplitTabComponent,
    TAB_COLORS,
    TabContextMenuItemProvider,
} from 'tabby-core'
import { SidebarPlusVisibilityService } from '../visibility.service'

interface GroupedTabsView {
    id: string
    name: string
    color: string|null
    foreground: string|null
    collapsed: boolean
    tabs: BaseTabComponent[]
}

interface TabRuntimeState {
    progress: number|null
    activity: boolean
    subscriptions: Subscription
}

interface TabDragData {
    tab: BaseTabComponent
    groupId: string
}

const UNGROUPED_ID = 'ungrouped'
const COLLAPSED_STORAGE_KEY = 'sidebarPlusCollapsedTabGroups'
const GROUP_ORDER_STORAGE_KEY = 'sidebarPlusTabGroupOrder'

/**
 * 标签栏的文件夹分组视图。
 *
 * 替换 Tabby 原生 `.tabs` 条：每个侧边栏文件夹一个彩色标题，组内标签
 * 可以展开/收起。标签归属在第一次看到它时快照（tab → groupId），因此
 * 之后在侧边栏移动 profile 不会把已打开的标签改到别的组里。
 *
 * Tabby 没有导出 `TabHeaderComponent` 所在的 NgModule，插件模板里不能
 * 直接写 `<tab-header>`；这里按它的结构重画一份标签，行为（选中、关闭、
 * 重命名、右键菜单）由本组件自己接回 AppService/PlatformService。
 */
@Component({
    selector: 'sidebar-plus-grouped-tabs',
    // Tabby load-time plugin bundles cannot fetch template/style files at
    // runtime (JIT has no resource loader): both are inlined by webpack.
    template: require('./groupedTabs.component.pug'),
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SidebarPlusGroupedTabsComponent implements OnInit, OnDestroy {
    readonly ungroupedId = UNGROUPED_ID
    readonly closingGroupIds = new Set<string>()
    groups: GroupedTabsView[] = []
    tooltipTab: BaseTabComponent|null = null
    tooltipX = 0
    tooltipY = 0

    private subscriptions = new Subscription()
    private tabGroupIds = new WeakMap<BaseTabComponent, string>()
    private tabStates = new Map<BaseTabComponent, TabRuntimeState>()
    private groupMeta = new Map<string, PartialProfileGroup<ProfileGroup>>()
    private groupOrder = new Map<string, number>()
    private groupOrderOverride: string[] = []
    private collapsedIds = new Set<string>()
    private refreshQueued = false
    private refreshToken = 0
    private destroyed = false
    private tooltipTimer: number|null = null
    private scrollFrame: number|null = null
    private dragging = false
    private groupDragClickBlockedUntil = 0
    private contextMenuProviders: TabContextMenuItemProvider[]

    constructor (
        public app: AppService,
        public config: ConfigService,
        public sidebarVisibility: SidebarPlusVisibilityService,
        private profilesService: ProfilesService,
        private platform: PlatformService,
        private cdr: ChangeDetectorRef,
        private host: ElementRef<HTMLElement>,
        @Optional() @Inject(TabContextMenuItemProvider) contextMenuProviders: TabContextMenuItemProvider[]|null,
    ) {
        this.contextMenuProviders = (contextMenuProviders ?? []).sort((a, b) => a.weight - b.weight)
        this.loadCollapsed()
        this.loadGroupOrder()
    }

    ngOnInit (): void {
        this.subscriptions.add(this.sidebarVisibility.changed.subscribe(() => this.cdr.markForCheck()))
        this.subscriptions.add(this.app.tabsChanged$.subscribe(() => this.scheduleRefresh()))
        // 选中状态变了不需要重建分组，但 OnPush 视图要重新检查。
        this.subscriptions.add(this.app.activeTabChange$.subscribe(tab => {
            if (tab) {
                this.expandGroupOf(tab)
            }
            this.cdr.markForCheck()
            this.scheduleActiveTabScroll()
        }))
        this.subscriptions.add(this.config.changed$.subscribe(() => this.scheduleRefresh()))
        this.scheduleRefresh()
    }

    ngOnDestroy (): void {
        this.destroyed = true
        this.refreshToken++
        this.subscriptions.unsubscribe()
        this.hideTooltip()
        if (this.scrollFrame !== null) {
            window.cancelAnimationFrame(this.scrollFrame)
            this.scrollFrame = null
        }
        for (const state of this.tabStates.values()) {
            state.subscriptions.unsubscribe()
        }
        this.tabStates.clear()
    }

    toggleGroup (group: GroupedTabsView, event: MouseEvent): void {
        event.preventDefault()
        if (performance.now() < this.groupDragClickBlockedUntil) {
            return
        }
        this.hideTooltip()
        group.collapsed = !group.collapsed
        if (group.collapsed) {
            this.collapsedIds.add(group.id)
        } else {
            this.collapsedIds.delete(group.id)
        }
        this.saveCollapsed()
        this.cdr.markForCheck()
        if (group.collapsed && group.tabs.includes(this.app.activeTab)) {
            // 收起当前组时，优先切换到右侧可见标签，其次是左侧。
            const index = this.groups.indexOf(group)
            const nextGroup = this.groups.slice(index + 1).find(entry => !entry.collapsed)
                ?? this.groups.slice(0, index).reverse().find(entry => !entry.collapsed)
            if (nextGroup) {
                this.app.selectTab(nextGroup.tabs[this.groups.indexOf(nextGroup) > index ? 0 : nextGroup.tabs.length - 1])
            }
        }
    }

    async onGroupClose (event: MouseEvent, group: GroupedTabsView): Promise<void> {
        event.preventDefault()
        event.stopPropagation()
        this.hideTooltip()
        if (this.closingGroupIds.has(group.id)) {
            return
        }
        this.closingGroupIds.add(group.id)
        try {
            // 使用点击时的快照，逐个保留会话关闭确认；取消后停止关闭后续标签。
            for (const tab of [...group.tabs]) {
                if (this.destroyed) {
                    break
                }
                await this.app.closeTab(tab, true, true)
                if (this.destroyed || this.app.tabs.includes(tab)) {
                    break
                }
            }
        } finally {
            this.closingGroupIds.delete(group.id)
            if (!this.destroyed) {
                this.cdr.markForCheck()
            }
        }
    }

    indexOf (tab: BaseTabComponent): number {
        return this.app.tabs.indexOf(tab)
    }

    get allowCrossGroupDrag (): boolean {
        return this.config.store.sidebarPlus?.groupTabsCrossGroupDrag ?? false
    }

    /**
     * 只有打开“跨组拖动”时，各组的 cdkDropList 才互相连接；
     * 否则拖拽连目标组都进不去，不会出现落点后又弹回去的错觉。
     */
    connectedGroupListIds (currentGroupId: string): string[] {
        if (!this.allowCrossGroupDrag) {
            return []
        }
        return this.groups
            .filter(group => group.id !== currentGroupId && !group.collapsed)
            .map(group => `sp-group-${group.id}`)
    }

    onGroupHeaderKeyDown (event: KeyboardEvent, group: GroupedTabsView): void {
        if (event.ctrlKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
            event.preventDefault()
            event.stopPropagation()
            this.moveGroupBy(group.id, event.key === 'ArrowLeft' ? -1 : 1)
            return
        }
        this.navigateTabStrip(event)
    }

    onGroupDragStarted (): void {
        this.dragging = true
        this.hideTooltip()
        this.groupDragClickBlockedUntil = Number.POSITIVE_INFINITY
    }

    onGroupDragEnded (): void {
        this.dragging = false
        this.groupDragClickBlockedUntil = performance.now() + 250
    }

    onTabDragStarted (): void {
        this.dragging = true
        this.hideTooltip()
    }

    onTabDragEnded (): void {
        this.dragging = false
    }

    /** 从侧边栏、活动会话或快捷键选中一个被收起的标签时，把它的组展开。 */
    private expandGroupOf (tab: BaseTabComponent): void {
        const groupId = this.tabGroupIds.get(tab)
        if (!groupId) {
            return
        }
        const group = this.groups.find(entry => entry.id === groupId)
        if (!group?.collapsed || this.closingGroupIds.has(groupId)) {
            return
        }
        group.collapsed = false
        this.collapsedIds.delete(groupId)
        this.saveCollapsed()
    }

    tabState (tab: BaseTabComponent): TabRuntimeState|undefined {
        return this.tabStates.get(tab)
    }

    async onTabContextMenu (event: MouseEvent, tab: BaseTabComponent): Promise<void> {
        this.hideTooltip()
        event.preventDefault()
        event.stopPropagation()
        const items = await this.buildContextMenu(tab)
        if (!this.destroyed) {
            await this.platform.popupContextMenu(items, event)
        }
    }

    onTabMouseUp (event: MouseEvent, tab: BaseTabComponent): void {
        // 中键关闭，和原生标签一致。
        if (event.button === 1) {
            event.preventDefault()
            event.stopPropagation()
            void this.app.closeTab(tab, true)
        }
    }

    onTabMouseDown (event: MouseEvent, tab: BaseTabComponent): void {
        this.hideTooltip()
        if (event.button === 0 && this.app.activeTab !== tab) {
            this.app.selectTab(tab)
        }
    }

    onTabClose (event: MouseEvent, tab: BaseTabComponent): void {
        event.preventDefault()
        event.stopPropagation()
        this.hideTooltip()
        void this.app.closeTab(tab, true)
    }

    /** 鼠标滚轮在标签条上时横向滚动，省得去找细滚动条。 */
    onWheel (event: WheelEvent): void {
        this.hideTooltip()
        if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
            return
        }
        const element = event.currentTarget as HTMLElement
        if (element.scrollWidth <= element.clientWidth) {
            return
        }
        element.scrollLeft += event.deltaY
        event.preventDefault()
    }

    /** 悬停后在标签下方显示完整标题，拖动期间不弹出。 */
    onTabMouseEnter (event: MouseEvent, tab: BaseTabComponent): void {
        this.hideTooltip()
        if (this.dragging) {
            return
        }
        const target = event.currentTarget as HTMLElement
        this.tooltipTimer = window.setTimeout(() => {
            this.tooltipTimer = null
            const rect = target.getBoundingClientRect()
            this.tooltipX = Math.max(150, Math.min(window.innerWidth - 150, rect.left + rect.width / 2))
            this.tooltipY = rect.bottom + 8
            this.tooltipTab = tab
            this.cdr.markForCheck()
        }, 650)
    }

    onTabMouseLeave (): void {
        this.hideTooltip()
    }

    hideTooltip (): void {
        if (this.tooltipTimer !== null) {
            window.clearTimeout(this.tooltipTimer)
            this.tooltipTimer = null
        }
        if (this.tooltipTab) {
            this.tooltipTab = null
            if (!this.destroyed) {
                this.cdr.markForCheck()
            }
        }
    }

    onTabDoubleClick (event: MouseEvent, tab: BaseTabComponent): void {
        event.stopPropagation()
        void this.app.renameTab(tab)
    }

    /**
     * 拖动标签：组内排序，或拖到另一个组改变归属。
     *
     * 显示顺序按分组排列，和 `app.tabs` 的全局顺序可能不同；落点之后把
     * `app.tabs` 重排成“按组展开”的顺序，后续拖动就始终有确定的索引。
     * 固定标签由 Tabby 的 `moveTabToIndex` 自行夹取边界。
     */
    onTabDrop (event: CdkDragDrop<string>): void {
        this.hideTooltip()
        if (!event.isPointerOverContainer) {
            return
        }
        const dragData = event.item.data as TabDragData
        const tab = dragData.tab
        const targetGroupId = event.container.data
        if (targetGroupId !== dragData.groupId && !this.allowCrossGroupDrag) {
            return
        }
        if (targetGroupId !== dragData.groupId) {
            this.tabGroupIds.set(tab, targetGroupId)
        }

        const targetTabs = (this.groups.find(group => group.id === targetGroupId)?.tabs ?? [])
            .filter(candidate => candidate !== tab)
        targetTabs.splice(event.currentIndex, 0, tab)

        const order: BaseTabComponent[] = []
        for (const group of this.groups) {
            order.push(...(group.id === targetGroupId ? targetTabs : group.tabs.filter(candidate => candidate !== tab)))
        }
        this.applyTabOrder(order)
    }

    onTabKeyDown (event: KeyboardEvent, group: GroupedTabsView, tab: BaseTabComponent): void {
        if (event.ctrlKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
            event.preventDefault()
            event.stopPropagation()
            this.moveTabWithinGroup(group, tab, group.tabs.indexOf(tab) + (event.key === 'ArrowLeft' ? -1 : 1))
            return
        }
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            event.stopPropagation()
            this.app.selectTab(tab)
        } else {
            this.navigateTabStrip(event)
        }
    }

    canEnterTabGroup = (drag: CdkDrag<TabDragData>, drop: CdkDropList<string>): boolean => {
        return drag.data.groupId === drop.data || this.allowCrossGroupDrag
    }

    canCloseTab (tab: BaseTabComponent): boolean {
        return !this.config.store.terminal.hideCloseButton && !tab.effectivelyPinned
    }

    showProfileIcon (tab: BaseTabComponent): boolean {
        return this.config.store.terminal.showTabProfileIcon && !!tab.icon
    }

    /** 拖动整组：只在标签栏里调整分组顺序，不修改侧边栏的文件夹排序。 */
    onGroupDrop (event: CdkDragDrop<string>): void {
        this.hideTooltip()
        if (!event.isPointerOverContainer) {
            return
        }
        const groupId = event.item.data as string
        this.moveGroupToIndex(groupId, event.currentIndex)
    }

    trackGroup (_index: number, group: GroupedTabsView): string {
        return group.id
    }

    trackTab (_index: number, tab: BaseTabComponent): BaseTabComponent {
        return tab
    }

    private async buildContextMenu (tab: BaseTabComponent): Promise<MenuItemOptions[]> {
        let items: MenuItemOptions[] = []
        for (const section of await Promise.all(this.contextMenuProviders.map(x => x.getItems(tab, true)))) {
            items.push({ type: 'separator' })
            items = items.concat(section)
        }
        if (tab instanceof SplitTabComponent) {
            const focused = tab.getFocusedTab()
            if (focused) {
                for (let section of await Promise.all(this.contextMenuProviders.map(x => x.getItems(focused, true)))) {
                    section = section.filter(item => !items.some(existing => existing.label === item.label))
                    if (section.length) {
                        items.push({ type: 'separator' })
                        items = items.concat(section)
                    }
                }
            }
        }
        return items.slice(1)
    }

    private scheduleRefresh (): void {
        if (this.destroyed || this.refreshQueued) {
            return
        }
        this.refreshQueued = true
        queueMicrotask(() => {
            this.refreshQueued = false
            void this.refresh()
        })
    }

    private async refresh (): Promise<void> {
        if (this.destroyed) {
            return
        }
        const token = ++this.refreshToken
        let meta: PartialProfileGroup<ProfileGroup>[]
        try {
            meta = await this.profilesService.getProfileGroups({ includeNonUserGroup: true })
        } catch (error) {
            if (!this.destroyed) {
                console.error('[tabby-better-sidebar] Could not read profile groups for the tab bar:', error)
            }
            return
        }
        // 两组刷新重叠时（例如切换 workspace 同时 config 又保存），只提交最新一次。
        if (token !== this.refreshToken) {
            return
        }
        this.groupMeta = new Map(meta.map(group => [group.id, group]))
        this.groupOrder = new Map(meta.map((group, index) => [group.id, index]))

        const activeTab = this.app.activeTab
        const revealActiveTab = activeTab && !this.tabStates.has(activeTab)
        const tabsByGroup = new Map<string, BaseTabComponent[]>()
        for (const tab of this.app.tabs) {
            const groupId = this.groupIdFor(tab)
            const tabs = tabsByGroup.get(groupId) ?? []
            tabs.push(tab)
            tabsByGroup.set(groupId, tabs)
            this.ensureTabState(tab)
        }
        this.pruneTabStates(new Set(this.app.tabs))

        const groups: GroupedTabsView[] = []
        for (const [id, tabs] of tabsByGroup) {
            const group = this.groupMeta.get(id)
            const color = id === UNGROUPED_ID ? '#8a8d91' : (group?.color ?? null)
            groups.push({
                id,
                name: group?.name ?? (id === UNGROUPED_ID ? 'Ungrouped' : id),
                color,
                foreground: null,
                collapsed: this.collapsedIds.has(id),
                tabs,
            })
        }

        groups.sort((a, b) => {
            // 手动拖过整组之后，本机的组顺序优先；没拖过的组按侧边栏顺序。
            const overrideA = this.groupOrderOverride.indexOf(a.id)
            const overrideB = this.groupOrderOverride.indexOf(b.id)
            if (overrideA !== -1 || overrideB !== -1) {
                if (overrideA === -1) {
                    return 1
                }
                if (overrideB === -1) {
                    return -1
                }
                return overrideA - overrideB
            }
            const orderA = this.groupOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER
            const orderB = this.groupOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER
            return orderA - orderB || a.name.localeCompare(b.name)
        })

        // 没有显式设置颜色的文件夹按侧边栏里的先后取色，顺序稳定，
        // 增删其他组时不会把已有的颜色洗牌。
        const palette = TAB_COLORS
            .map(entry => entry.value)
            .filter((value): value is string => typeof value === 'string')
        for (const group of groups) {
            if (!group.color && group.id !== UNGROUPED_ID) {
                const index = this.groupOrder.get(group.id) ?? 0
                group.color = palette[index % palette.length]
            }
            group.foreground = group.color ? this.groupForeground(group.color) : null
        }

        this.groups = groups
        // 新标签选中事件可能早于分组刷新，归属确定后补做展开。
        if (revealActiveTab) {
            this.expandGroupOf(activeTab)
            this.scheduleActiveTabScroll()
        }
        this.cdr.markForCheck()
    }

    /**
     * 标签第一次出现时记下它属于哪个文件夹，随后一直沿用。
     * 拆分的标签取第一个带 profile 的面板。
     */
    private groupIdFor (tab: BaseTabComponent): string {
        const cached = this.tabGroupIds.get(tab)
        if (cached) {
            // 文件夹被删掉后，已经缓存的归属也要退回“未分组”。
            if (cached === UNGROUPED_ID || this.groupMeta.has(cached)) {
                return cached
            }
            this.tabGroupIds.set(tab, UNGROUPED_ID)
            return UNGROUPED_ID
        }

        let groupId = (tab as unknown as { profile?: { group?: string } }).profile?.group
        const isSplit = tab instanceof SplitTabComponent
        if (!groupId && isSplit) {
            for (const pane of tab.getAllTabs()) {
                groupId = (pane as unknown as { profile?: { group?: string } }).profile?.group
                if (groupId) {
                    break
                }
            }
        }
        // 空的拆分标签还没有面板，等面板加进来（tabsChanged$ 会再触发）再归属。
        if (!groupId && isSplit && tab.getAllTabs().length === 0) {
            return UNGROUPED_ID
        }
        if (!groupId || !this.groupMeta.has(groupId)) {
            groupId = UNGROUPED_ID
        }

        this.tabGroupIds.set(tab, groupId)
        return groupId
    }

    /** 每个标签的进度、活动点和标题变化只订阅一次，避免模板 async 反复重订阅。 */
    private ensureTabState (tab: BaseTabComponent): void {
        if (this.tabStates.has(tab)) {
            return
        }
        const state: TabRuntimeState = {
            progress: null,
            activity: false,
            subscriptions: new Subscription(),
        }
        state.subscriptions.add(tab.progress$.subscribe(progress => {
            state.progress = progress
            this.cdr.markForCheck()
        }))
        state.subscriptions.add(tab.activity$.subscribe(activity => {
            state.activity = activity
            this.cdr.markForCheck()
        }))
        state.subscriptions.add(tab.titleChange$.subscribe(() => this.cdr.markForCheck()))
        this.tabStates.set(tab, state)
    }

    private pruneTabStates (current: Set<BaseTabComponent>): void {
        for (const [tab, state] of this.tabStates) {
            if (current.has(tab)) {
                continue
            }
            state.subscriptions.unsubscribe()
            this.tabStates.delete(tab)
        }
    }

    private loadCollapsed (): void {
        try {
            const stored = JSON.parse(window.localStorage.getItem(COLLAPSED_STORAGE_KEY) ?? '[]')
            if (Array.isArray(stored)) {
                this.collapsedIds = new Set(stored.filter((id): id is string => typeof id === 'string'))
            }
        } catch {
            this.collapsedIds = new Set()
        }
    }

    private loadGroupOrder (): void {
        try {
            const stored = JSON.parse(window.localStorage.getItem(GROUP_ORDER_STORAGE_KEY) ?? '[]')
            if (Array.isArray(stored)) {
                this.groupOrderOverride = stored.filter((id): id is string => typeof id === 'string')
            }
        } catch {
            this.groupOrderOverride = []
        }
    }

    private saveGroupOrder (): void {
        window.localStorage.setItem(GROUP_ORDER_STORAGE_KEY, JSON.stringify(this.groupOrderOverride))
    }

    private moveGroupToIndex (groupId: string, targetIndex: number): void {
        const order = this.groups.map(group => group.id)
        const currentIndex = order.indexOf(groupId)
        if (currentIndex === -1) {
            return
        }
        order.splice(currentIndex, 1)
        const boundedIndex = Math.max(0, Math.min(targetIndex, order.length))
        if (boundedIndex === currentIndex) {
            return
        }
        order.splice(boundedIndex, 0, groupId)
        this.groupOrderOverride = order
        this.saveGroupOrder()
        this.scheduleRefresh()
    }

    private moveGroupBy (groupId: string, offset: number): void {
        const currentIndex = this.groups.findIndex(group => group.id === groupId)
        if (currentIndex !== -1) {
            this.moveGroupToIndex(groupId, currentIndex + offset)
        }
    }

    private moveTabWithinGroup (group: GroupedTabsView, tab: BaseTabComponent, targetIndex: number): void {
        const tabs = [...group.tabs]
        const index = tabs.indexOf(tab)
        const boundedIndex = Math.max(0, Math.min(targetIndex, tabs.length - 1))
        if (index === -1 || index === boundedIndex) {
            return
        }
        tabs.splice(index, 1)
        tabs.splice(boundedIndex, 0, tab)

        const order: BaseTabComponent[] = []
        for (const entry of this.groups) {
            order.push(...(entry.id === group.id ? tabs : entry.tabs))
        }
        this.applyTabOrder(order)
    }

    /** 鼠标拖动与键盘排序共用同一条提交路径。 */
    private applyTabOrder (order: BaseTabComponent[]): void {
        for (const candidate of this.app.tabs) {
            if (!order.includes(candidate)) {
                order.push(candidate)
            }
        }
        for (let target = 0; target < order.length; target++) {
            if (this.app.tabs[target] !== order[target]) {
                this.app.moveTabToIndex(order[target], target)
            }
        }
        this.scheduleRefresh()
    }

    private scheduleActiveTabScroll (): void {
        if (this.destroyed) {
            return
        }
        if (this.scrollFrame !== null) {
            window.cancelAnimationFrame(this.scrollFrame)
        }
        this.scrollFrame = window.requestAnimationFrame(() => {
            this.scrollFrame = null
            this.scrollActiveTabIntoView()
        })
    }

    private scrollActiveTabIntoView (): void {
        const scrollContainer = this.host.nativeElement.querySelector<HTMLElement>('.sp-tab-groups')
        const activeTab = this.host.nativeElement.querySelector<HTMLElement>('.sp-tab.active')
        if (!activeTab || !scrollContainer) {
            return
        }
        const tabRect = activeTab.getBoundingClientRect()
        const containerRect = scrollContainer.getBoundingClientRect()
        let left = scrollContainer.scrollLeft
        if (tabRect.left < containerRect.left) {
            left -= containerRect.left - tabRect.left
        } else if (tabRect.right > containerRect.right) {
            left += tabRect.right - containerRect.right
        } else {
            return
        }
        scrollContainer.scrollTo({
            left,
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        })
    }

    private navigateTabStrip (event: KeyboardEvent): void {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
            return
        }
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            return
        }
        const items = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('.sp-tab-group-header, .sp-tab'))
        const index = items.indexOf(event.currentTarget as HTMLElement)
        const targetIndex = event.key === 'Home' ? 0
            : event.key === 'End' ? items.length - 1
                : index + (event.key === 'ArrowLeft' ? -1 : 1)
        const target = items[Math.max(0, Math.min(targetIndex, items.length - 1))]
        if (!target) {
            return
        }
        event.preventDefault()
        event.stopPropagation()
        const tabIndex = target.dataset.tabIndex
        if (tabIndex !== undefined) {
            this.app.selectTab(this.app.tabs[Number(tabIndex)])
        }
        target.focus({ preventScroll: true })
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }

    private groupForeground (color: string): string {
        const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)
        if (!match) {
            return '#202124'
        }
        const hex = match[1].length === 3 ? match[1].split('').map(digit => digit + digit).join('') : match[1]
        const value = parseInt(hex, 16)
        const channels = [value >> 16, (value >> 8) & 255, value & 255].map(channel => {
            const level = channel / 255
            return level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4
        })
        const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
        return luminance > 0.179 ? '#202124' : '#fff'
    }

    private saveCollapsed (): void {
        window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify([...this.collapsedIds]))
    }
}
