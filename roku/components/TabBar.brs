sub init()
    m.names = ["Home", "Search", "Library", "Friends", "Taste"]
    m.on = m.top.FindNode("on")
    m.focus = m.top.FindNode("focus")
    m.labelGroup = m.top.FindNode("labels")
    m.labels = []
    m.lefts = []
    font = SiteFont("bold", 30)
    x = 0
    for each name in m.names
        lbl = m.labelGroup.CreateChild("Label")
        lbl.font = font
        lbl.text = name
        lbl.color = "0xFBEEE4FF"
        lbl.height = 64
        lbl.vertAlign = "center"
        lbl.translation = [x + 26, 0]
        m.labels.Push(lbl)
        m.lefts.Push(x)
        x = x + 26 + lbl.BoundingRect().width + 26 + 8
    end for
    m.top.ObserveField("focusedChild", "onFocusChange")
    onIndex()
end sub

' Moves the pills to the tab you're on.
sub onIndex()
    i = m.top.index
    if i < 0 or i >= m.labels.Count() then return
    w = m.labels[i].BoundingRect().width + 52
    m.on.translation = [m.lefts[i], 0]
    m.on.width = w
    m.focus.translation = [m.lefts[i], 0]
    m.focus.width = w
    paint()
end sub

sub onFocusChange()
    paint()
end sub

' Like the website's tabs: the open tab sits in a see-through outlined pill. When the remote is
' on the tabs, that pill turns solid white with dark letters (Netflix style), so it's easy to
' spot from the couch.
sub paint()
    focused = m.top.HasFocus()
    m.focus.visible = focused
    m.on.visible = not focused
    for i = 0 to m.labels.Count() - 1
        if focused and i = m.top.index
            m.labels[i].color = "0x1B0B10FF"
        else
            m.labels[i].color = "0xFBEEE4FF"
        end if
    end for
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    if key = "left" and m.top.index > 0
        m.top.index = m.top.index - 1
        m.top.picked = m.top.index
        return true
    else if key = "right" and m.top.index < m.labels.Count() - 1
        m.top.index = m.top.index + 1
        m.top.picked = m.top.index
        return true
    else if key = "down" or key = "OK"
        m.top.enter = true
        return true
    end if
    return false
end function
