import AppKit

struct EditMenuEntry {
    let title: String
    let action: Selector
    let key: String
}

enum EditMenu {
    static let title = "Editar"
    static let entries = [
        EditMenuEntry(title: "Recortar", action: #selector(NSText.cut(_:)), key: "x"),
        EditMenuEntry(title: "Copiar", action: #selector(NSText.copy(_:)), key: "c"),
        EditMenuEntry(title: "Colar", action: #selector(NSText.paste(_:)), key: "v"),
        EditMenuEntry(title: "Selecionar tudo", action: #selector(NSText.selectAll(_:)), key: "a"),
    ]

    static func mainMenu() -> NSMenu {
        let main = NSMenu()
        main.addItem(NSMenuItem(title: "", action: nil, keyEquivalent: ""))
        let edit = NSMenu(title: title)
        for entry in entries {
            edit.addItem(NSMenuItem(title: entry.title, action: entry.action, keyEquivalent: entry.key))
        }
        let holder = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        holder.submenu = edit
        main.addItem(holder)
        return main
    }

    static func install() {
        guard NSApp.mainMenu?.item(withTitle: title) == nil else { return }
        NSApp.mainMenu = mainMenu()
    }
}
