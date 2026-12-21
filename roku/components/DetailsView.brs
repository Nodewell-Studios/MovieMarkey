sub init()
    m.art = m.top.FindNode("art")
    m.card = m.top.FindNode("card")
    m.cardTitle = m.top.FindNode("cardTitle")
    m.title = m.top.FindNode("title")
    m.meta = m.top.FindNode("meta")
    m.by = m.top.FindNode("by")
    m.why = m.top.FindNode("why")
    m.overview = m.top.FindNode("overview")
    m.buttons = m.top.FindNode("buttons")
    m.note = m.top.FindNode("note")
    m.bg = m.top.FindNode("bg")
    m.star = m.top.FindNode("star")
    m.score = m.top.FindNode("score")
    m.bubble = m.top.FindNode("bubble")
    m.bubbleBg = m.top.FindNode("bubbleBg")
    ' The website's fonts (source/util.brs SiteFont)
    m.meta.font = SiteFont("body", 32)
    m.by.font = SiteFont("body", 28)
    m.why.font = SiteFont("bold", 29)
    m.score.font = SiteFont("bold", 32)
    m.overview.font = SiteFont("body", 30)
    m.note.font = SiteFont("bold", 28)
    m.cardTitle.font = SiteFont("title", 56)
    m.buttons.textFont = SiteFont("bold", 32)
    m.buttons.focusedTextFont = SiteFont("bold", 32)
    m.buttons.ObserveField("buttonSelected", "onButton")
    m.top.ObserveField("focusedChild", "onFocusChange")
    m.status = ""
    m.task = invalid
    m.markTask = invalid
end sub

sub onFocusChange()
    if m.top.HasFocus() then m.buttons.SetFocus(true)
end sub

sub onMovie()
    movie = m.top.movie
    if movie = invalid then return
    m.top.closed = false
    m.top.changed = false
    m.note.text = ""
    m.title.font = SiteFont("title", TitleSize(movie.title, 96))
    m.title.text = UCase(movie.title)
    ShowScore(m.star, m.score, movie)
    m.meta.text = MetaLine(movie)
    m.by.text = ByLine(movie)
    ShowWhy(m.bubble, m.bubbleBg, m.why, movie.why)
    m.overview.text = ""
    m.card.color = GenreColor(movie.genres)
    m.cardTitle.text = UCase(movie.title)
    if movie.poster <> invalid and movie.poster <> ""
        m.art.uri = movie.poster
        m.bg.uri = BlurryPoster(movie.poster)
        m.bg.visible = true
    else
        m.art.uri = ""
        m.bg.visible = false
    end if
    m.status = ""
    setButtons()
    m.task = CallApi({ action: "movie", token: m.top.token, id: movie.id }, "onDetails")
end sub

' The description and whether it's on your list, fresh from the server.
sub onDetails()
    res = m.task.response
    if res = invalid then return
    if res.code = 401
        m.top.unlinked = true
        return
    end if
    if res.ok and res.data <> invalid
        if res.data.overview <> invalid then m.overview.text = res.data.overview
        if res.data.status <> invalid then m.status = res.data.status
        setButtons()
    end if
end sub

sub setButtons()
    if m.status = "watched"
        m.buttons.buttons = ["Back"]
        m.note.text = "You've watched this one. Rate and review it on the website."
    else if m.status = "want"
        m.buttons.buttons = ["Remove from Up next", "Back"]
    else
        m.buttons.buttons = ["+  Mark it", "Back"]
    end if
    m.buttons.SetFocus(true)
end sub

sub onButton()
    labels = m.buttons.buttons
    choice = labels[m.buttons.buttonSelected]
    if choice = "Back"
        m.top.closed = true
    else if choice = "+  Mark it"
        mark(true)
    else if choice = "Remove from Up next"
        mark(false)
    end if
end sub

sub mark(isOn as Boolean)
    m.note.text = "Saving..."
    m.markTask = CallApi({ action: "mark", token: m.top.token, id: m.top.movie.id, on: isOn }, "onMarked")
end sub

sub onMarked()
    res = m.markTask.response
    if res = invalid then return
    if res.code = 401
        m.top.unlinked = true
        return
    end if
    if res.ok and res.data <> invalid
        m.status = res.data.status
        m.top.changed = true
        if m.status = "want"
            m.note.text = "Marked! It's in Up next on every screen."
        else
            m.note.text = "Removed from Up next."
        end if
        setButtons()
    else
        m.note.text = "Couldn't save that. Try again in a minute."
    end if
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if press and key = "back"
        m.top.closed = true
        return true
    end if
    return false
end function
