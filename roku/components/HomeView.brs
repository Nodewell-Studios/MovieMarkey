sub init()
    m.rows = m.top.FindNode("rows")
    m.loading = m.top.FindNode("loading")
    m.menu = m.top.FindNode("menu")
    m.menuButtons = m.top.FindNode("menuButtons")
    m.heroArt = m.top.FindNode("heroArt")
    m.heroCard = m.top.FindNode("heroCard")
    m.heroCardTitle = m.top.FindNode("heroCardTitle")
    m.eyebrow = m.top.FindNode("eyebrow")
    m.title = m.top.FindNode("title")
    m.meta = m.top.FindNode("meta")
    m.by = m.top.FindNode("by")
    m.why = m.top.FindNode("why")
    m.heroBg = m.top.FindNode("heroBg")
    m.star = m.top.FindNode("star")
    m.score = m.top.FindNode("score")
    m.bubble = m.top.FindNode("bubble")
    m.bubbleBg = m.top.FindNode("bubbleBg")
    ' The website's fonts (source/util.brs SiteFont)
    m.rows.rowLabelFont = SiteFont("head", 44)
    m.eyebrow.font = SiteFont("bold", 26)
    m.meta.font = SiteFont("body", 32)
    m.by.font = SiteFont("body", 27)
    m.why.font = SiteFont("bold", 29)
    m.score.font = SiteFont("bold", 32)
    m.heroCardTitle.font = SiteFont("title", 46)
    m.loading.font = SiteFont("body", 36)
    m.top.FindNode("menuTitle").font = SiteFont("title", 56)
    m.menuButtons.textFont = SiteFont("bold", 32)
    m.menuButtons.focusedTextFont = SiteFont("bold", 32)
    m.titleFonts = {}
    m.rows.ObserveField("rowItemFocused", "onFocusMovie")
    m.rows.ObserveField("rowItemSelected", "onPick")
    m.menuButtons.ObserveField("buttonSelected", "onMenu")
    m.task = invalid
    m.data = invalid
    m.top.ObserveField("focusedChild", "onFocusChange")
end sub

' Home got focus from the scene: pass it to the rows (or the menu, if it's open).
sub onFocusChange()
    if m.top.HasFocus()
        if m.menu.visible
            m.menuButtons.SetFocus(true)
        else
            m.rows.SetFocus(true)
        end if
    end if
end sub

' A new key (just linked): forget what was loaded; it loads when the screen opens.
sub onToken()
    m.data = invalid
    if m.top.visible and m.top.token <> "" then load()
end sub

' The screen was opened from the tabs: load it the first time.
sub onActive()
    if m.data = invalid and m.top.token <> "" then load()
end sub

sub onReload()
    if m.top.reload and m.top.token <> "" then load()
end sub

sub load()
    m.loading.text = "Loading your movies..."
    m.loading.visible = (m.data = invalid)
    m.task = CallApi({ action: m.top.mode, token: m.top.token }, "onLoaded")
end sub

sub onLoaded()
    res = m.task.response
    if res = invalid then return
    if res.code = 401
        m.top.unlinked = true
        return
    end if
    if not res.ok or res.data = invalid
        if m.data = invalid
            m.loading.text = "Can't reach MovieMarkey right now. Press * and Refresh to try again."
            m.loading.visible = true
        end if
        return
    end if
    m.loading.visible = false
    m.data = res.data
    show(res.data)
end sub

' Builds the rows. Markey's #1 pick goes first in the first row, so the top of the screen shows it
' when the app opens.
sub show(data as Object)
    root = CreateObject("roSGNode", "ContentNode")
    first = true
    for each row in data.rows
        rowNode = root.CreateChild("ContentNode")
        rowNode.title = row.title
        items = row.items
        if first and data.hero <> invalid and m.top.mode = "home"
            rowNode.title = "Markey's picks for you"
            addMovie(rowNode, data.hero, true)
        end if
        for each movie in items
            addMovie(rowNode, movie, false)
        end for
        first = false
    end for
    if first and data.hero <> invalid
        ' No rows at all, only the one big pick.
        rowNode = root.CreateChild("ContentNode")
        rowNode.title = "Markey's picks for you"
        addMovie(rowNode, data.hero, true)
    end if
    if root.GetChildCount() = 0
        if m.top.mode = "library"
            m.loading.text = "Mark or rate movies and they'll show up here."
        else
            m.loading.text = "Rate a few movies on the website and Markey will fill this up."
        end if
        m.loading.visible = true
        return
    end if
    focus = m.rows.rowItemFocused
    m.rows.content = root
    if focus <> invalid and focus.Count() = 2 and focus[0] < root.GetChildCount() and focus[0] > 0
        m.rows.jumpToRowItem = focus
    end if
    if m.top.IsInFocusChain() and not m.menu.visible then m.rows.SetFocus(true)
    onFocusMovie()
end sub

sub addMovie(rowNode as Object, movie as Object, isTop as Boolean)
    item = rowNode.CreateChild("ContentNode")
    item.title = movie.title
    item.HDPosterUrl = movie.poster
    item.FHDPosterUrl = movie.poster
    item.AddFields({ movie: movie, isTop: isTop, tint: GenreColor(movie.genres) })
end sub

' The top of the screen follows the poster you're on.
sub onFocusMovie()
    content = m.rows.content
    focus = m.rows.rowItemFocused
    if content = invalid or focus = invalid or focus.Count() < 2 then return
    row = content.GetChild(focus[0])
    if row = invalid then return
    item = row.GetChild(focus[1])
    if item = invalid then return
    movie = item.movie
    if item.isTop
        m.eyebrow.text = "MARKEY'S #1 PICK FOR YOU"
    else
        m.eyebrow.text = UCase(row.title)
    end if
    size = TitleSize(movie.title, 112)
    key = size.ToStr()
    if m.titleFonts[key] = invalid then m.titleFonts[key] = SiteFont("title", size)
    m.title.font = m.titleFonts[key]
    m.title.text = UCase(movie.title)
    ShowScore(m.star, m.score, movie)
    m.meta.text = MetaLine(movie)
    m.by.text = ByLine(movie)
    ShowWhy(m.bubble, m.bubbleBg, m.why, movie.why)
    if movie.poster <> invalid and movie.poster <> ""
        m.heroBg.uri = BlurryPoster(movie.poster)
        m.heroBg.visible = true
        m.heroArt.uri = movie.poster
        m.heroArt.visible = true
        m.heroCard.visible = false
        m.heroCardTitle.visible = false
    else
        m.heroBg.visible = false
        m.heroArt.visible = false
        m.heroCard.color = item.tint
        m.heroCard.visible = true
        m.heroCardTitle.text = UCase(movie.title)
        m.heroCardTitle.visible = true
    end if
end sub

sub onPick()
    content = m.rows.content
    pick = m.rows.rowItemSelected
    if content = invalid or pick = invalid then return
    item = content.GetChild(pick[0]).GetChild(pick[1])
    if item <> invalid then m.top.selected = item.movie
end sub

sub openMenu()
    m.menu.visible = true
    m.menuButtons.SetFocus(true)
end sub

sub closeMenu()
    m.menu.visible = false
    m.rows.SetFocus(true)
end sub

sub onMenu()
    choice = m.menuButtons.buttonSelected
    closeMenu()
    if choice = 0
        m.loading.text = "Refreshing..."
        load()
    else if choice = 1
        ' Forget this TV's key. The website's "Unlink all TVs" also works from anywhere.
        m.top.unlinked = true
    end if
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    if key = "options"
        if m.menu.visible then closeMenu() else openMenu()
        return true
    end if
    if key = "back" and m.menu.visible
        closeMenu()
        return true
    end if
    ' Keep the remote inside the Options menu while it's open.
    if m.menu.visible and (key = "up" or key = "down" or key = "left" or key = "right") then return true
    return false
end function
