sub init()
    m.body = m.top.FindNode("body")
    m.ring = m.top.FindNode("ring")
    m.card = m.top.FindNode("card")
    m.cardTitle = m.top.FindNode("cardTitle")
    m.art = m.top.FindNode("art")
    m.cardTitle.font = SiteFont("title", 40)
end sub

sub onContent()
    item = m.top.itemContent
    if item = invalid then return
    m.card.color = item.tint
    m.cardTitle.text = UCase(item.title)
    m.art.uri = item.HDPosterUrl
end sub

sub onFocus()
    f = m.top.focusPercent
    s = 1 + 0.07 * f
    m.body.scale = [s, s]
    m.ring.opacity = f
end sub
