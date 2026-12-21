sub init()
    m.loading = m.top.FindNode("loading")
    m.body = m.top.FindNode("body")
    m.tiles = m.top.FindNode("tiles")
    m.columns = m.top.FindNode("columns")
    m.styleName = m.top.FindNode("styleName")
    m.styleNote = m.top.FindNode("styleNote")
    m.favs = m.top.FindNode("favs")
    m.top.FindNode("heading").font = SiteFont("title", 84)
    m.loading.font = SiteFont("body", 34)
    m.styleName.font = SiteFont("title", 60)
    m.styleNote.font = SiteFont("body", 30)
    m.favs.font = SiteFont("body", 28)
    m.data = invalid
    m.task = invalid
end sub

'' A new link (or no link) means a different person: the old taste must not stay on screen.
'
' If you do this: only forget the data here
' Then this happens: after "Unlink this TV" the last person's numbers are still drawn,
' and the next person to link sees them until their own arrive.
sub onToken()
    m.data = invalid
    m.body.visible = false
    m.loading.text = ""
end sub

' Loads every time it opens, so it's up to date after rating movies on the website.
sub onActive()
    if m.top.token = "" then return
    if m.data = invalid then m.loading.text = "Loading your taste..."
    m.task = CallApi({ action: "taste", token: m.top.token }, "onLoaded")
end sub

sub onLoaded()
    res = m.task.response
    if res = invalid then return
    if res.code = 401
        m.top.unlinked = true
        return
    end if
    if not res.ok or res.data = invalid
        if m.data = invalid then m.loading.text = "Can't reach MovieMarkey right now. Open Taste again in a minute."
        return
    end if
    m.data = res.data
    m.loading.text = ""
    m.body.visible = true
    show(res.data)
end sub

sub show(t as Object)
    ' The four numbers, like the website's stat tiles.
    m.tiles.RemoveChildrenIndex(m.tiles.GetChildCount(), 0)
    avg = "-"
    if t.avg <> invalid then avg = NumText(t.avg)
    tiles = [[NumText(t.watched), "watched"], [NumText(t.hours), "hours"], [avg, "average stars"], [NumText(t.marked), "marked"]]
    for i = 0 to 3
        x = i * 448
        tile = m.tiles.CreateChild("Poster")
        tile.uri = "pkg:/images/codebox.9.png"
        tile.translation = [x, 0]
        tile.width = 424
        tile.height = 160
        big = m.tiles.CreateChild("Label")
        big.font = SiteFont("title", 84)
        big.color = "0xDE2A35FF"
        big.text = tiles[i][0]
        big.translation = [x + 26, 10]
        small = m.tiles.CreateChild("Label")
        small.font = SiteFont("body", 26)
        small.color = "0xD6BCC6FF"
        small.text = tiles[i][1]
        small.translation = [x + 28, 108]
    end for
    m.styleName.text = UCase(t.style.label)
    note = t.style.note
    if t.tags <> invalid and t.tags.Count() > 0 then note = note + "    " + JoinText(t.tags, "  ·  ")
    m.styleNote.text = note

    ' Three columns of bars: top genres, go-to directors, favourite decades.
    m.columns.RemoveChildrenIndex(m.columns.GetChildCount(), 0)
    addColumn(0, "Top genres", t.genres, true)
    addColumn(600, "Go-to directors", t.directors, false)
    addColumn(1200, "Favourite decades", t.decades, false)

    if t.favourites <> invalid and t.favourites.Count() > 0
        names = []
        for each f in t.favourites
            names.Push(f.title)
        end for
        m.favs.text = "Highest rated:  " + JoinText(names, "  ·  ")
    else
        m.favs.text = ""
    end if
end sub

sub addColumn(x as Integer, title as String, groups as Object, genreColours as Boolean)
    head = m.columns.CreateChild("Label")
    head.font = SiteFont("bold", 30)
    head.color = "0xFBEEE4FF"
    head.text = title
    head.translation = [x, 0]
    if groups = invalid or groups.Count() = 0
        none = m.columns.CreateChild("Label")
        none.font = SiteFont("body", 26)
        none.color = "0xD6BCC6FF"
        none.text = "Rate a few more movies to see this."
        none.translation = [x, 50]
        return
    end if
    most = 1
    for each g in groups
        if g.count > most then most = g.count
    end for
    y = 54
    n = 0
    for each g in groups
        if n >= 5 then exit for
        name = m.columns.CreateChild("Label")
        name.font = SiteFont("body", 26)
        name.color = "0xFBEEE4FF"
        name.text = g.name
        name.width = 200
        name.translation = [x, y]
        track = m.columns.CreateChild("Poster")
        track.uri = "pkg:/images/bar.9.png"
        track.blendColor = "0x3D2632FF"
        track.translation = [x + 210, y + 8]
        track.width = 220
        track.height = 18
        bar = m.columns.CreateChild("Poster")
        bar.uri = "pkg:/images/bar.9.png"
        if genreColours then bar.blendColor = GenreColor([g.name]) else bar.blendColor = "0xDE2A35FF"
        bar.translation = [x + 210, y + 8]
        w = Int(220 * g.count / most)
        if w < 18 then w = 18
        bar.width = w
        bar.height = 18
        num = m.columns.CreateChild("Label")
        num.font = SiteFont("body", 24)
        num.color = "0xD6BCC6FF"
        line = NumText(g.count)
        if g.avg <> invalid then line = line + "  ·  " + NumText(g.avg)
        num.text = line
        num.translation = [x + 445, y]
        y = y + 52
        n = n + 1
    end for
end sub
