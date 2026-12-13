import { ApplicationRef, ComponentRef, EnvironmentInjector, Injectable, NgZone, OnDestroy, createComponent } from '@angular/core'
import { ConfigService, HostWindowService } from 'tabby-core'
import { SidebarPlusGroupedTabsComponent } from './components/groupedTabs.component'

const GROUPED_TABS_CLASS = 'sidebar-plus-grouped-tabs'

/** 管理插件 Tab 栏的开关、全屏挂载及资源释放。 */
@Injectable({ providedIn: 'root' })
export class SidebarPlusGroupedTabsService implements OnDestroy {
    private tabsRef: ComponentRef<SidebarPlusGroupedTabsComponent>|null = null
    private observer: MutationObserver|null = null
    private enabled = false

    constructor (
        private appRef: ApplicationRef,
        private environmentInjector: EnvironmentInjector,
        private config: ConfigService,
        private hostWindow: HostWindowService,
        private zone: NgZone,
    ) { }

    sync (pluginEnabled: boolean): void {
        const location = this.config.store.appearance?.tabsLocation
        this.enabled = pluginEnabled
            && (this.config.store.sidebarPlus?.groupTabsByFolder ?? true)
            && location !== 'left'
            && location !== 'right'
        if (!this.enabled) {
            this.stop()
            return
        }
        this.observeTabBar()
        this.mount()
    }

    ngOnDestroy (): void {
        this.stop()
    }

    private mount (): void {
        const content = document.querySelector<HTMLElement>('.content.main')
        const tabBar = content?.querySelector<HTMLElement>(':scope > .tab-bar')
        const nativeTabs = tabBar?.querySelector<HTMLElement>(':scope > .tabs')
        const standalone = !tabBar && this.hostWindow.isFullscreen
        if (!content || (!nativeTabs && !standalone)) {
            this.detach()
            return
        }

        if (!this.tabsRef) {
            this.tabsRef = createComponent(SidebarPlusGroupedTabsComponent, {
                environmentInjector: this.environmentInjector,
            })
            this.appRef.attachView(this.tabsRef.hostView)
        }
        // 全屏切换只移动现有视图，保留标签归属和事件订阅。
        const root = this.tabsRef.location.nativeElement as HTMLElement
        root.classList.toggle('sp-fullscreen-tabs', standalone)
        if (root.parentElement !== (nativeTabs?.parentElement ?? content)) {
            this.tabsRef.instance.hideTooltip()
            if (nativeTabs) {
                nativeTabs.insertAdjacentElement('afterend', root)
            } else {
                content.insertBefore(root, content.firstChild)
            }
            this.tabsRef.changeDetectorRef.detectChanges()
        }
        document.body.classList.add(GROUPED_TABS_CLASS)
    }

    /** 临时脱离宿主时保留组件，等待标签栏重新出现。 */
    private detach (): void {
        document.body.classList.remove(GROUPED_TABS_CLASS)
        if (this.tabsRef) {
            this.tabsRef.instance.hideTooltip()
            this.tabsRef.location.nativeElement.remove()
        }
    }

    /** 关闭功能时停止监听并释放视图，已打开的终端会话由 Tabby 保留。 */
    private stop (): void {
        this.enabled = false
        this.observer?.disconnect()
        this.observer = null
        this.detach()
        if (this.tabsRef) {
            this.appRef.detachView(this.tabsRef.hostView)
            this.tabsRef.destroy()
            this.tabsRef = null
        }
    }

    private observeTabBar (): void {
        if (this.observer) {
            return
        }
        // ready$ 发出时主内容区可能还没渲染，先监听稳定的窗口容器。
        const container = document.querySelector('.window.h-100.d-flex')
        if (!container) {
            return
        }
        this.zone.runOutsideAngular(() => {
            this.observer = new MutationObserver(records => {
                const tabBarChanged = records.some(({ target }) => target === container
                    || (target instanceof Element && target.matches('.content.main, .tab-bar')))
                if (this.enabled && tabBarChanged) {
                    this.zone.run(() => this.mount())
                }
            })
            this.observer.observe(container, { childList: true, subtree: true })
        })
    }
}
