sub init()
    m.top.backgroundColor = "0x140A10FF"
    m.top.backgroundUri = ""
    m.link = m.top.FindNode("link")
    m.details = m.top.FindNode("details")
    m.tabs = m.top.FindNode("tabs")
    m.hint = m.top.FindNode("hint")
    m.hint.font = SiteFont("body", 24)
    m.top.FindNode("wordmark").font = SiteFont("title", 80)
    ' The screens, in the same order as the tabs (TabBar.brs).
    m.order = ["home", "search", "library", "friends", "taste"]
    m.screens = {}
    for each name in m.order
        view = m.top.FindNode(name)
        m.screens[name] = view
        view.ObserveField("selected", "onSelected")
        view.ObserveField("unlinked", "onUnlinked")
    end for
    m.current = "home"
    m.token = ""
    m.tabs.ObserveField("picked", "onTabPicked")
    m.tabs.ObserveField("enter", "onTabEnter")
    m.link.ObserveField("token", "onLinked")
    m.details.ObserveField("closed", "onDetailsClosed")
    m.details.ObserveField("unlinked", "onUnlinked")
    token = LoadToken()
    if token = ""
        showLink()
    else
        startApp(token)
    end if
end sub

sub showLink()
    for each name in m.order
        m.screens[name].visible = false
    end for
    m.details.visible = false
    m.tabs.visible = false
    m.hint.visible = false
    m.link.visible = true
    m.link.start = true
    m.link.SetFocus(true)
end sub

sub startApp(token as String)
    m.token = token
    m.link.visible = false
    m.tabs.visible = true
    for each name in m.order
        m.screens[name].token = token
    end for
    m.tabs.index = 0
    showScreen("home", true)
end sub

' Shows one screen. focusIt: move the remote into it (otherwise the tabs keep it).
sub showScreen(name as String, focusIt as Boolean)
    for each n in m.order
        m.screens[n].visible = (n = name)
    end for
    m.current = name
    m.hint.visible = (name = "home")
    m.screens[name].active = true
    if focusIt then m.screens[name].SetFocus(true)
end sub

sub onTabPicked()
    showScreen(m.order[m.tabs.picked], false)
end sub

sub onTabEnter()
    m.screens[m.current].SetFocus(true)
end sub

' The link screen got a key for this TV: keep it and go Home.
sub onLinked()
    token = m.link.token
    if token = "" then return
    SaveToken(token)
    startApp(token)
end sub

' A poster was picked on any screen: open its details on top.
sub onSelected(event as Object)
    movie = event.GetData()
    if movie = invalid then return
    m.details.token = m.token
    m.details.movie = movie
    m.details.visible = true
    m.details.SetFocus(true)
end sub

sub onDetailsClosed()
    if not m.details.closed then return
    m.details.visible = false
    ' Marked or unmarked something: the screens that show it catch up.
    if m.details.changed
        m.screens["home"].reload = true
        m.screens["library"].reload = true
    end if
    m.screens[m.current].SetFocus(true)
end sub

' The server no longer knows this TV (unlinked on the website, or Unlink this TV).
sub onUnlinked(event as Object)
    if event.GetData() <> true then return
    SaveToken("")
    m.token = ""
    showLink()
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press or m.link.visible or m.details.visible then return false
    if key = "up" and not m.tabs.HasFocus()
        ' Nothing above on this screen: go to the tabs.
        m.tabs.SetFocus(true)
        return true
    end if
    if key = "back"
        if m.current <> "home"
            m.tabs.index = 0
            showScreen("home", true)
            return true
        else if m.tabs.HasFocus()
            m.screens["home"].SetFocus(true)
            return true
        end if
    end if
    return false
end function
