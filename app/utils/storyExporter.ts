import {
  formatDuration,
  formatHour,
  formatNumber,
  formatShortDate,
  STORY_CATALOG,
  WEEKDAY_NAMES
} from '~/utils/igParser'
import type { WrappedReport } from '~/types/wrapped'

const W = 1080
const H = 1920
const DISPLAY_FONT = '"Archivo Black", "Space Grotesk", system-ui, sans-serif'
const BODY_FONT = '"Space Grotesk", system-ui, sans-serif'
const MONO_FONT = '"IBM Plex Mono", ui-monospace, monospace'

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines = 3): number {
  const words = text.split(/\s+/)
  let line = ''
  let lines = 0
  let curY = y
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i]!
    if (ctx.measureText(test).width > maxWidth && line) {
      lines++
      if (lines >= maxLines) {
        ctx.fillText(`${line.slice(0, Math.max(0, line.length - 1))}…`, x, curY)
        return curY + lineHeight
      }
      ctx.fillText(line, x, curY)
      line = words[i]!
      curY += lineHeight
    } else {
      line = test
    }
  }
  if (line) {
    ctx.fillText(line, x, curY)
    curY += lineHeight
  }
  return curY
}

function drawStarburst(ctx: CanvasRenderingContext2D, cx: number, cy: number, spikes: number, outerR: number, innerR: number, rot: number, color: string) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(rot)
  ctx.beginPath()
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR
    const a = (i * Math.PI) / spikes
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
  ctx.restore()
}

function drawFlatBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, borderColor = '#0B0B0B', shadowColor = '#0B0B0B', shadowOffset = 14) {
  ctx.fillStyle = shadowColor
  ctx.fillRect(x + shadowOffset, y + shadowOffset, w, h)
  ctx.fillStyle = fill
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = borderColor
  ctx.lineWidth = 6
  ctx.strokeRect(x, y, w, h)
}

function drawPosterBackdrop(ctx: CanvasRenderingContext2D, storyId: string, bg1: string, bg2: string, bg3: string) {
  ctx.fillStyle = bg1
  ctx.fillRect(0, 0, W, H)

  // Hard-edged flat geometric motifs matching the live MotionStage!
  if (storyId === 'intro' || storyId === 'ratio') {
    ctx.beginPath()
    ctx.arc(W * 0.94, H * 0.08, 420, 0, Math.PI * 2)
    ctx.fillStyle = bg2
    ctx.fill()
    for (let i = 0; i < 4; i++) {
      ctx.beginPath()
      ctx.arc(W * 0.88, H * 0.9, 340 - i * 64, 0, Math.PI * 2)
      ctx.strokeStyle = i % 2 === 0 ? '#0B0B0B' : '#FFFFFF'
      ctx.lineWidth = 22
      ctx.stroke()
    }
    drawStarburst(ctx, W * 0.85, H * 0.25, 12, 92, 46, 0.2, '#FFE600')
  } else if (storyId === 'persona') {
    drawStarburst(ctx, W * 0.5, H * 0.45, 16, 860, 480, 0.15, '#0B0B0B')
    ctx.fillStyle = '#C8F700'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(280, 0)
    ctx.lineTo(0, 280)
    ctx.closePath()
    ctx.fill()
  } else {
    // Bold diagonal band + crisp circle + checkerboard footer accent
    ctx.save()
    ctx.translate(W * 0.92, H * 0.22)
    ctx.rotate(-0.24)
    ctx.fillStyle = bg2
    ctx.globalAlpha = 0.28
    ctx.fillRect(-160, -900, 320, 2200)
    ctx.restore()

    ctx.beginPath()
    ctx.arc(W * 0.08, H * 0.94, 240, 0, Math.PI * 2)
    ctx.fillStyle = bg3
    ctx.fill()

    drawStarburst(ctx, W * 0.88, H * 0.14, 10, 86, 42, 0.35, bg2)
  }

  // Thick outer editorial border
  ctx.strokeStyle = '#0B0B0B'
  ctx.lineWidth = 14
  ctx.strokeRect(7, 7, W - 14, H - 14)
}

function drawChrome(ctx: CanvasRenderingContext2D, report: WrappedReport, kicker: string, ink: string, accent: string) {
  // Kicker stamp
  ctx.fillStyle = '#0B0B0B'
  ctx.fillRect(76, 86, 420, 62)
  ctx.strokeStyle = ink === '#0B0B0B' ? '#0B0B0B' : '#F6F2E8'
  ctx.lineWidth = 4
  ctx.strokeRect(76, 86, 420, 62)
  ctx.fillStyle = accent === '#0B0B0B' ? '#C8F700' : accent
  ctx.fillRect(98, 107, 20, 20)
  ctx.fillStyle = '#F6F2E8'
  ctx.font = `700 24px ${MONO_FONT}`
  ctx.textBaseline = 'middle'
  ctx.fillText(kicker, 134, 117)

  // Year stamp right
  ctx.fillStyle = ink
  ctx.font = `900 32px ${DISPLAY_FONT}`
  ctx.textAlign = 'right'
  ctx.fillText(`'${String(report.year).slice(-2)}`, W - 76, 117)
  ctx.textAlign = 'left'

  // Footer rule
  ctx.fillStyle = ink
  ctx.fillRect(76, H - 148, W - 152, 5)
  ctx.font = `700 28px ${MONO_FONT}`
  ctx.fillText(`@${report.username.toUpperCase()}`, 76, H - 94)
}

export async function renderStoryToBlob(storyId: string, report: WrappedReport): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => {})
  }

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas export is unavailable in this browser.')

  const meta = STORY_CATALOG[storyId] || STORY_CATALOG.intro!
  const { bg1, bg2, bg3, accent, ink } = meta.exportTheme

  drawPosterBackdrop(ctx, storyId, bg1, bg2, bg3)
  drawChrome(ctx, report, meta.kicker, ink, accent)

  ctx.textBaseline = 'top'
  ctx.fillStyle = ink
  ctx.font = `900 96px ${DISPLAY_FONT}`
  wrapText(ctx, meta.title.toUpperCase(), 76, 200, W - 152, 96, 2)

  if (storyId === 'intro') {
    const reelsPct = Math.round(report.counts.reelLikeSharePct)
    drawFlatBox(ctx, 76, 480, W - 152, 520, '#0B0B0B', '#0B0B0B', '#FF3B1F', 20)
    ctx.fillStyle = '#C8F700'
    ctx.font = `700 28px ${MONO_FONT}`
    ctx.fillText('WHAT YOU DO ON INSTAGRAM', 132, 540)
    ctx.font = `900 230px ${DISPLAY_FONT}`
    ctx.fillText(`${reelsPct}%`, 124, 590)
    ctx.fillStyle = '#F6F2E8'
    ctx.font = `900 44px ${DISPLAY_FONT}`
    ctx.fillText(`REELS VS ${100 - reelsPct}% POSTS.`, 132, 860)

    drawFlatBox(ctx, 76, 1080, W - 152, 160, '#FFE600', '#0B0B0B', '#0B0B0B', 14)
    ctx.fillStyle = '#0B0B0B'
    ctx.font = `700 34px ${MONO_FONT}`
    ctx.fillText(`${formatNumber(report.counts.reelsLiked)} REELS · ${formatNumber(report.counts.postsLiked)} POSTS`, 120, 1142)
  } else if (storyId === 'tally') {
    drawFlatBox(ctx, 76, 450, W - 152, 940, '#F6F2E8', '#0B0B0B', '#0B0B0B', 20)
    const rows = [
      ['REELS LIKED', formatNumber(report.counts.reelsLiked), '#1B45F5'],
      ['COMMENTS LIKED', formatNumber(report.counts.commentsLikedTotal), '#0B0B0B'],
      ['REELS IN DMS', formatNumber(report.counts.reelsSharedTotal), '#FF1F7A', `↑ ${formatNumber(report.counts.reelsSharedSent)} · ${formatNumber(report.counts.reelsSharedReceived)} ↓`],
      ['VIEWED (30D)', formatNumber(report.counts.reelsViewed), '#0B0B0B'],
      ['EST. WATCH TIME', `${Math.round(report.counts.estimatedWatchMinutes / 60)}H`, '#0B0B0B']
    ]
    rows.forEach(([label, val, color, sub], i) => {
      const y = 520 + i * 165
      ctx.fillStyle = '#0B0B0B'
      ctx.font = `700 32px ${MONO_FONT}`
      ctx.fillText(label!, 132, y + 26)
      if (sub) {
        ctx.fillStyle = '#57534E'
        ctx.font = `700 22px ${MONO_FONT}`
        ctx.fillText(sub, 132, y + 70)
      }
      ctx.fillStyle = color!
      ctx.font = `900 84px ${DISPLAY_FONT}`
      ctx.textAlign = 'right'
      ctx.fillText(val!, W - 132, y)
      ctx.textAlign = 'left'
      if (i < rows.length - 1) {
        ctx.fillStyle = '#0B0B0B'
        ctx.fillRect(132, y + 124, W - 264, 4)
      }
    })
  } else if (storyId === 'rhythm') {
    drawFlatBox(ctx, 76, 450, W - 152, 260, '#FF3B1F', '#F6F2E8', '#C8F700', 18)
    ctx.fillStyle = '#F6F2E8'
    ctx.font = `900 58px ${DISPLAY_FONT}`
    ctx.fillText(`${report.rhythm.chronotypeEmoji} ${report.rhythm.chronotype.toUpperCase()}`, 124, 505)
    ctx.font = `700 32px ${BODY_FONT}`
    ctx.fillText(`PEAK: ${formatHour(report.rhythm.peakHour)} · ${WEEKDAY_NAMES[report.rhythm.peakWeekday]?.toUpperCase()}`, 124, 608)

    drawFlatBox(ctx, 76, 770, W - 152, 480, '#141414', '#F6F2E8', '#FF3B1F', 16)
    const maxH = Math.max(...report.rhythm.hourly.map(h => h.count), 1)
    const bw = (W - 252) / 24
    report.rhythm.hourly.forEach((h, i) => {
      const bh = Math.max(18, (h.count / maxH) * 320)
      ctx.fillStyle = h.hour === report.rhythm.peakHour ? '#C8F700' : (h.hour < 5 ? '#FF3B1F' : '#F6F2E8')
      ctx.fillRect(126 + i * bw + 3, 1170 - bh, bw - 6, bh)
    })

    drawFlatBox(ctx, 76, 1320, W - 152, 220, '#C8F700', '#0B0B0B', '#0B0B0B', 14)
    ctx.fillStyle = '#0B0B0B'
    ctx.font = `900 84px ${DISPLAY_FONT}`
    ctx.fillText(`${Math.round(report.rhythm.lateNightPct)}% AFTER MIDNIGHT`, 124, 1388)
  } else if (storyId === 'persona') {
    const peakMonth = [...report.rhythm.monthly].sort((a, b) => (b.likedReels + b.sharedReels) - (a.likedReels + a.sharedReels))[0]
    const topBuddy = report.topReelBuddies[0]
    const vibeList = report.topHashtags.length > 0
      ? report.topHashtags.slice(0, 3).map(t => t.tag)
      : report.topTopics.slice(0, 3)

    drawFlatBox(ctx, 76, 400, W - 152, 1200, '#F6F2E8', '#0B0B0B', '#0B0B0B', 24)
    ctx.fillStyle = '#FF3B1F'
    ctx.font = `700 28px ${MONO_FONT}`
    ctx.fillText(`@${report.username.toUpperCase()} · ${report.year} VERDICT`, 132, 462)
    ctx.fillStyle = '#0B0B0B'
    ctx.font = `900 74px ${DISPLAY_FONT}`
    wrapText(ctx, `${report.archetype.emoji} ${report.archetype.title.toUpperCase()}`, 132, 518, W - 264, 82, 2)
    ctx.font = `600 32px ${BODY_FONT}`
    wrapText(ctx, report.archetype.subtitle, 132, 712, W - 264, 46, 2)

    const quad: Array<[string, string, string, string]> = [
      [formatNumber(report.counts.reelsLiked), `REELS · ${Math.round(report.counts.reelLikeSharePct)}% LIKES`, '#0B0B0B', '#C8F700'],
      [formatNumber(report.counts.commentsLikedTotal), 'CMTS LIKED', '#1B45F5', '#FFFFFF'],
      [formatNumber(report.counts.reelsSharedTotal), `↑ ${formatNumber(report.counts.reelsSharedSent)} · ${formatNumber(report.counts.reelsSharedReceived)} ↓`, '#FF3B1F', '#FFFFFF'],
      [
        report.rhythm.longestSession ? formatDuration(report.rhythm.longestSession.durationMinutes) : formatHour(report.rhythm.peakHour),
        report.rhythm.longestSession ? 'LONGEST BINGE' : 'PEAK HOUR',
        '#FFE600',
        '#0B0B0B'
      ]
    ]
    const cw = (W - 292) / 2
    quad.forEach(([v, l, bg, fg], i) => {
      const col = i % 2
      const row = Math.floor(i / 2)
      const qx = 132 + col * (cw + 28)
      const qy = 860 + row * 204
      ctx.fillStyle = bg
      ctx.fillRect(qx, qy, cw, 176)
      ctx.fillStyle = fg
      ctx.font = `900 66px ${DISPLAY_FONT}`
      ctx.fillText(v, qx + 28, qy + 30)
      ctx.font = `700 21px ${MONO_FONT}`
      ctx.fillText(l, qx + 28, qy + 122)
    })

    // Dashed rule
    ctx.strokeStyle = '#0B0B0B'
    ctx.lineWidth = 4
    ctx.setLineDash([12, 10])
    ctx.beginPath()
    ctx.moveTo(132, 1296)
    ctx.lineTo(W - 132, 1296)
    ctx.stroke()
    ctx.setLineDash([])

    ctx.fillStyle = '#0B0B0B'
    ctx.font = `700 26px ${MONO_FONT}`
    let fy = 1330
    if (report.topLikedCreators[0]) {
      ctx.fillText(`#1 CREATOR: @${report.topLikedCreators[0].username.toUpperCase()}`, 132, fy)
      fy += 54
    }
    if (topBuddy) {
      const label = topBuddy.longestStreakDays ? `TWIN: ${topBuddy.name.toUpperCase()} (${topBuddy.longestStreakDays}D)` : `BUDDY: ${topBuddy.name.toUpperCase()}`
      ctx.fillText(`#1 ${label}`.slice(0, 40), 132, fy)
      fy += 54
    }
    if (peakMonth || report.topReactions[0]) {
      const parts: string[] = []
      if (peakMonth) parts.push(`PEAK: ${peakMonth.month.toUpperCase()}`)
      if (report.topReactions[0]) parts.push(`TOP: ${report.topReactions[0].emoji}`)
      ctx.fillText(parts.join(' · '), 132, fy)
      fy += 54
    }
    if (vibeList.length > 0) {
      ctx.fillText(`VIBE: ${vibeList.map(t => `#${t.toUpperCase()}`).join(' ')}`.slice(0, 40), 132, fy)
    }
  } else {
    // Clean bold poster fallback layout for every other story
    const heroStat = storyId === 'firstlikes'
      ? (report.firstReelLike ? formatShortDate(new Date(report.firstReelLike.ts * 1000).toISOString().slice(0, 10)).toUpperCase() : String(report.year))
      : storyId === 'twin'
        ? formatNumber(report.topReelBuddies[0]?.totalReels || 0)
        : storyId === 'calendar'
      ? `${report.rhythm.longestStreakDays}D`
      : storyId === 'session'
        ? formatDuration(report.rhythm.longestSession?.durationMinutes || 0)
        : storyId === 'dna'
          ? `#${(report.topHashtags[0]?.tag || 'REELS').toUpperCase()}`
          : storyId === 'ratio'
            ? `${report.likeBehavior.likeRatePct.toFixed(1)}%`
            : storyId === 'creators'
              ? `@${(report.topLikedCreators[0]?.username || 'IG').toUpperCase()}`
              : storyId === 'replay'
                ? `${report.topRepeatVideo?.count || 0}×`
                : storyId === 'comments'
                  ? formatNumber(report.counts.commentsLikedTotal)
                  : storyId === 'dms'
                    ? formatNumber(report.counts.reelsSharedTotal)
                    : storyId === 'emojis'
                      ? (report.topReactions[0]?.emoji || '❤️')
                      : storyId === 'ads'
                        ? `${report.adResistancePct.toFixed(1)}%`
                        : `${report.counts.savedCollectionsCount}`

    const heroLabel = storyId === 'firstlikes'
      ? 'FIRST REEL LIKED'
      : storyId === 'twin'
        ? `REELS WITH ${(report.topReelBuddies[0]?.name || 'YOUR TWIN').toUpperCase()}`
        : storyId === 'calendar'
      ? 'LONGEST DAILY STREAK'
      : storyId === 'session'
        ? 'LONGEST SCROLL BINGE'
        : storyId === 'dna'
          ? '#1 ALGORITHM INTEREST'
          : storyId === 'ratio'
            ? report.likeBehavior.verdict.toUpperCase()
            : storyId === 'creators'
              ? '#1 MOST LIKED CREATOR'
              : storyId === 'replay'
                ? 'MOST REPEATED VIDEO'
                : storyId === 'comments'
                  ? 'COMMENTS LIKED'
                  : storyId === 'dms'
                    ? 'REELS EXCHANGED IN DMS'
                    : storyId === 'emojis'
                      ? `#1 REACTION (${formatNumber(report.topReactions[0]?.count || 0)}×)`
                      : storyId === 'ads'
                        ? 'AD RESISTANCE SCORE'
                        : 'SAVED COLLECTIONS'

    drawFlatBox(ctx, 76, 460, W - 152, 460, '#0B0B0B', '#0B0B0B', '#F6F2E8', 20)
    ctx.fillStyle = '#C8F700'
    ctx.font = `700 28px ${MONO_FONT}`
    ctx.fillText(heroLabel, 128, 520)
    ctx.fillStyle = '#FFFFFF'
    ctx.font = `900 ${heroStat.length > 10 ? 74 : 156}px ${DISPLAY_FONT}`
    wrapText(ctx, heroStat, 128, 600, W - 256, 110, 2)

    // Secondary list box
    const lines: string[] = []
    if (storyId === 'dna') report.topHashtags.slice(0, 6).forEach((t, i) => lines.push(`${i + 1}. #${t.tag.toUpperCase()} — ${t.count}`))
    else if (storyId === 'creators') report.topLikedCreators.slice(0, 5).forEach((c, i) => lines.push(`${i + 1}. @${c.username.toUpperCase()} — ${c.count}`))
    else if (storyId === 'dms') report.topReelBuddies.slice(0, 5).forEach((b, i) => lines.push(`${i + 1}. ${b.name.toUpperCase()} — ${formatNumber(b.totalReels)}`))
    else if (storyId === 'emojis') report.topReactions.slice(0, 5).forEach((e, i) => lines.push(`${i + 1}. ${e.emoji}  —  ${formatNumber(e.count)}`))
    else if (storyId === 'comments' && report.topCommentDramaReel) lines.push(`DRAMA AWARD: ${report.topCommentDramaReel.count} COMMENTS LIKED ON 1 REEL`)
    else if (storyId === 'calendar' && report.rhythm.busiestDay) lines.push(`BIGGEST DAY: ${formatShortDate(report.rhythm.busiestDay.date).toUpperCase()}`)
    else if (storyId === 'ads') report.topAdvertisers.slice(0, 4).forEach((a, i) => lines.push(`${i + 1}. @${a.username.toUpperCase()} — ${a.count}×`))
    else report.savedCollections.slice(0, 5).forEach((c, i) => lines.push(`${i + 1}. ${c.name.toUpperCase()}`))

    if (lines.length > 0) {
      drawFlatBox(ctx, 76, 980, W - 152, 540, '#F6F2E8', '#0B0B0B', '#0B0B0B', 16)
      ctx.fillStyle = '#0B0B0B'
      ctx.font = `700 32px ${MONO_FONT}`
      lines.forEach((l, i) => {
        ctx.fillText(l.slice(0, 32), 124, 1045 + i * 82)
      })
    }
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Failed to encode story PNG.'))
    }, 'image/png', 1)
  })
}

export async function shareOrDownloadStory(storyId: string, report: WrappedReport): Promise<'shared' | 'downloaded'> {
  const blob = await renderStoryToBlob(storyId, report)
  const fileName = `instagram-reels-wrapped-${report.year}-${storyId}.png`

  if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
    try {
      const file = new File([blob], fileName, { type: 'image/png' })
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `My ${report.year} Instagram Reels Wrapped`,
          text: `My ${report.year} Instagram Reels Wrapped — ${STORY_CATALOG[storyId]?.title || 'Summary'}`
        })
        return 'shared'
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'shared'
    }
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
  return 'downloaded'
}
