sub init()
    m.list = m.top.FindNode("list")
    m.empty = m.top.FindNode("empty")
    m.panel = m.top.FindNode("panel")
    m.name = m.top.FindNode("name")
    m.pillBg = m.top.FindNode("pillBg")
    m.match = m.top.FindNode("match")
    m.stats = m.top.FindNode("stats")
    m.genres = m.top.FindNode("genres")
    m.style = m.top.FindNode("style")
    m.favs = m.top.FindNode("favs")
    m.top.FindNode("heading").font = SiteFont("title", 84)
    m.list.font = SiteFont("bold", 32)
    m.list.focusedFont = SiteFont("bold", 32)
    m.empty.font = SiteFont("body", 34)
    m.name.font = SiteFont("title", 104)
    m.match.font = SiteFont("bold", 30)
    m.stats.font = SiteFont("body", 32)
    m.genres.font = SiteFont("body", 28)
    m.style.font = SiteFont("bold", 30)
    m.favs.rowLabelFont = SiteFont("head", 40)
    m.list.ObserveField("itemFocused", "onFriend")
    m.favs.ObserveField("rowItemSelected", "onPick")
    m.top.ObserveField("focusedChild", "onFocusChange")
    m.data = invalid
    m.task = invalid
end sub

sub onToken()
    m.data = invalid
end sub

sub onActive()
    if m.data = invalid and m.top.token <> ""
        m.empty.text = "Loading your friends..."
        m.empty.visible = true
        m.task = CallApi({ action: "friends", token: m.top.token }, "onLoaded")
    end if
end sub

sub onFocusChange()
    if m.top.HasFocus()
        if m.data <> invalid and m.data.friends.Count() > 0 then m.list.SetFocus(true)
    end if
end sub

sub onLoaded()
    res = m.task.response
    if res = invalid then return
    if res.code = 401
        m.top.unlinked = true
        return
    end if
    if not res.ok or res.data = invalid
        m.empty.text = "Can't reach MovieMarkey right now. Open Friends again in a minute."
        return
    end if
    m.data = res.data
    if m.data.friends.Count() = 0
        m.empty.text = "No friends yet. Add them on the website (Friends tab), and their taste shows up here."
        m.empty.visible = true
        m.panel.visible = false
        return
    end if
    m.empty.visible = false
    root = CreateObject("roSGNode", "ContentNode")
    for each f in m.data.friends
        row = root.CreateChild("ContentNode")
        if f.match <> invalid
            row.title = "   " + f.name + "   " + NumText(f.match) + "%"
        else
            row.title = "   " + f.name
        end if
    end for
    m.list.content = root
    m.panel.visible = true
    if m.top.IsInFocusChain() then m.list.SetFocus(true)
    onFriend()
end sub

' Shows the friend the list is on.
sub onFriend()
    if m.data = invalid then return
    i = m.list.itemFocused
    if i < 0 or i >= m.data.friends.Count() then return
    f = m.data.friends[i]
    m.name.text = UCase(f.name)
    if f.match <> invalid
        m.match.text = NumText(f.match) + "% taste match"
    else
        ' A match needs 3 movies you've both rated. Never ask for fewer than 1 more,
        ' so the hint can't read "Rate -1 more movies".
        need = 3 - f.shared
        if need < 1 then need = 1
        word = " more movies"
        if need = 1 then word = " more movie"
        m.match.text = "Rate " + NumText(need) + word + " you've both seen for a match"
    end if
    FitChip(m.pillBg, m.match, 22, 22)
    line = NumText(f.watched) + " watched"
    if f.avg <> invalid then line = line + "  ·  " + NumText(f.avg) + " average"
    m.stats.text = line
    if f.genres.Count() > 0 then m.genres.text = "Loves " + JoinText(f.genres, ", ") else m.genres.text = ""
    m.style.text = f.style
    root = CreateObject("roSGNode", "ContentNode")
    row = root.CreateChild("ContentNode")
    row.title = f.name + "'s favourites"
    for each movie in f.favourites
        item = row.CreateChild("ContentNode")
        item.title = movie.title
        item.HDPosterUrl = movie.poster
        item.AddFields({ movie: movie, tint: GenreColor(movie.genres) })
    end for
    if f.favourites.Count() = 0 then row.title = f.name + " hasn't rated anything 4 stars or more yet"
    m.favs.content = root
end sub

sub onPick()
    pick = m.favs.rowItemSelected
    content = m.favs.content
    if content = invalid or pick = invalid then return
    item = content.GetChild(pick[0]).GetChild(pick[1])
    if item <> invalid then m.top.selected = item.movie
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    if key = "right" and m.list.HasFocus()
        content = m.favs.content
        if content <> invalid and content.GetChild(0).GetChildCount() > 0
            m.favs.SetFocus(true)
            return true
        end if
    end if
    if key = "left" and m.favs.IsInFocusChain()
        m.list.SetFocus(true)
        return true
    end if
    return false
end function
