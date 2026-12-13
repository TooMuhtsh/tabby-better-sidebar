// The tabby-core typings published on npm lag behind the Tabby desktop app's
// actual runtime API (observed: npm "nightly" tag vs. locally installed 1.0.235).
// These fields/methods exist at runtime; this augmentation just restores their types.
import 'tabby-core'

declare module 'tabby-core' {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    interface ProfileGroup {
        parentGroupId?: string
        icon?: string
        color?: string
    }

    interface ProfilesService {
        buildGroupTree<T extends ProfileGroup & { children: any }> (
            groups: PartialProfileGroup<T>[]
        ): PartialProfileGroup<T>[]
    }

    // Present in the installed app (1.0.238) but missing from the npm typings.
    interface AppService {
        moveTabToIndex (tab: BaseTabComponent, index: number): void
        closeTab (tab: BaseTabComponent, checkCanClose?: boolean, ignorePinned?: boolean): Promise<void>
    }

    // 本机 Tabby 已提供固定标签状态，npm 发布的类型声明尚未包含。
    interface BaseTabComponent {
        pinned: boolean
        readonly effectivelyPinned: boolean
    }

    // Both take a path the npm typings know nothing about, and both skip their
    // file dialog entirely when it is supplied — which is what makes them
    // usable for a transfer to a path we chose ourselves (piège #48). Declared
    // as extra overloads: the published signatures stay valid, so any call
    // written against them keeps compiling.
    interface PlatformService {
        startDownload (name: string, mode: number, size: number, filePath: string): Promise<FileDownload|null>
        startUpload (options: FileUploadOptions, paths: string[]): Promise<FileUpload[]>
        // The published signature takes no argument and claims to always answer
        // a string; the installed app takes a dialog title and button label,
        // and answers null when the user cancels. The null matters most: acting
        // on a cancelled pick as if it were a path would write into "null/".
        pickDirectory (title?: string, buttonLabel?: string): Promise<string|null>
    }
}
