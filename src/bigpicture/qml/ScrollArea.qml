import QtQuick

// Content that scrolls once it's taller than maxHeight, so a popup with a long
// list (many profiles, options, pads, players) never runs off the screen and
// its buttons stay reachable. Selection-driven: the owner calls show(item) when
// its selection moves; the mouse wheel scrolls it while the pointer is over it
// (input_mode.py eats wheel events, so they arrive as inputMode.wheel), and it
// can be dragged. A thin bar on the right, in the box's margin, shows where you
// are. With `fill` the content gets exactly maxHeight (it scrolls itself).
Item {
    id: root
    property real maxHeight: 1e9
    property bool fill: false
    default property alias content: inner.data
    readonly property bool scrolls: !fill && inner.height > view.height + 1

    implicitHeight: fill ? maxHeight : Math.min(inner.height, Math.max(0, maxHeight))
    height: implicitHeight

    function scrollBy(d) {
        view.contentY = Math.max(0, Math.min(view.contentHeight - view.height, view.contentY + d))
    }

    // Scroll just enough to show the whole item (a row inside this area).
    function show(item) {
        if (!item || !scrolls) return
        const y = item.mapToItem(inner, 0, 0).y
        const m = Theme.px(6)
        if (y - m < view.contentY) view.contentY = Math.max(0, y - m)
        else if (y + item.height + m > view.contentY + view.height)
            view.contentY = Math.min(view.contentHeight - view.height, y + item.height + m - view.height)
    }

    function toTop() { view.contentY = 0 }

    Flickable {
        id: view
        anchors.fill: parent
        clip: true
        contentWidth: width
        contentHeight: inner.height
        interactive: root.scrolls
        boundsBehavior: Flickable.StopAtBounds
        // Shrinking (rows removed, the window got bigger): stay in range.
        onHeightChanged: if (contentY > Math.max(0, contentHeight - height)) contentY = Math.max(0, contentHeight - height)

        Item {
            id: inner
            width: view.width
            height: root.fill ? view.height : childrenRect.height
        }
    }

    Rectangle {
        visible: root.scrolls
        anchors { right: parent.right; rightMargin: -Theme.px(18) }
        width: Theme.px(6)
        radius: width / 2
        color: Theme.line
        y: view.visibleArea.yPosition * root.height
        height: view.visibleArea.heightRatio * root.height
    }

    HoverHandler { id: hover }
    Connections {
        target: inputMode
        function onWheel(steps) {
            if (root.visible && root.scrolls && hover.hovered) root.scrollBy(steps * Theme.px(90))
        }
    }
}
