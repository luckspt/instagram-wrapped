import { buildArchetype, buildStoryIds } from '~/utils/igParser'
import type { WrappedReport } from '~/types/wrapped'

/**
 * Fully fictional demo dataset so anyone can preview all 15 animated stories
 * instantly without uploading an Instagram export.
 */
export function createSampleReport(): WrappedReport {
  const base: Omit<WrappedReport, 'archetype' | 'storyIds'> = {
    isSample: true,
    year: 2026,
    availableYears: [2026, 2025],
    generatedAt: Date.now(),
    username: 'doomscroll.demo',
    displayName: 'Alex Rivera',
    accountAgeYears: 6.4,
    signupTs: 1591000000,
    privateAccount: true,
    emojiPongHighScore: 47,
    coverageNote: [
      'Sample fictional data for preview',
      'Upload your own Instagram JSON export for your real stats'
    ],
    firstReelLike: {
      ts: 1767229200,
      url: 'https://www.instagram.com/reel/DS7pUsLCEPd/',
      owner: 'coffee.at.3am',
      caption: 'Me explaining why an espresso at 11 PM actually helps me focus…'
    },
    counts: {
      reelsLiked: 11482,
      postsLiked: 3104,
      totalLikes: 14586,
      reelLikeSharePct: 78.7,
      commentsLikedTotal: 21890,
      reelCommentsLiked: 20112,
      postCommentsLiked: 1778,
      reelCommentSharePct: 91.9,
      commentsWritten: 44,
      reelsViewed: 6420,
      reelsViewedMatchedLikes: 1218,
      videosWatchedTotal: 1180,
      videosWatchedUnique: 790,
      postsViewed: 1020,
      reelsSharedSent: 4320,
      reelsSharedReceived: 3890,
      reelsSharedTotal: 8210,
      totalSharesInDms: 9430,
      totalDmMessages: 28640,
      totalDmConversations: 48,
      dmReactionsDropped: 5890,
      dmReactionsReceived: 4720,
      savedPostsTotal: 84,
      savedReelsTotal: 77,
      savedCollectionsCount: 7,
      storyLikes: 294,
      adsViewed: 482,
      adsClicked: 5,
      linksVisited: 63,
      noteAndRepostInteractions: 540,
      recentlyUnfollowed: 89,
      closeFriends: 19,
      followersCount: 312,
      followingCount: 640,
      profileSearches: 14,
      keywordSearches: 7,
      threadsLiked: 820,
      threadsViewed: 960,
      audioFilesSent: 18,
      photosSent: 132,
      videosSent: 29,
      estimatedWatchMinutes: 8270
    },
    rhythm: {
      hourly: [
        { hour: 0, count: 1120 },
        { hour: 1, count: 780 },
        { hour: 2, count: 310 },
        { hour: 3, count: 110 },
        { hour: 4, count: 40 },
        { hour: 5, count: 32 },
        { hour: 6, count: 95 },
        { hour: 7, count: 240 },
        { hour: 8, count: 430 },
        { hour: 9, count: 520 },
        { hour: 10, count: 480 },
        { hour: 11, count: 610 },
        { hour: 12, count: 890 },
        { hour: 13, count: 940 },
        { hour: 14, count: 670 },
        { hour: 15, count: 590 },
        { hour: 16, count: 640 },
        { hour: 17, count: 760 },
        { hour: 18, count: 910 },
        { hour: 19, count: 1140 },
        { hour: 20, count: 1290 },
        { hour: 21, count: 1410 },
        { hour: 22, count: 1680 },
        { hour: 23, count: 1940 }
      ],
      weekday: [2890, 2110, 2040, 2180, 2240, 2610, 3140],
      monthly: [
        { month: 'Jan', index: 0, likedReels: 810, likedPosts: 240, sharedReels: 310, commentsLiked: 1420 },
        { month: 'Feb', index: 1, likedReels: 760, likedPosts: 210, sharedReels: 290, commentsLiked: 1310 },
        { month: 'Mar', index: 2, likedReels: 920, likedPosts: 260, sharedReels: 360, commentsLiked: 1690 },
        { month: 'Apr', index: 3, likedReels: 880, likedPosts: 230, sharedReels: 340, commentsLiked: 1580 },
        { month: 'May', index: 4, likedReels: 990, likedPosts: 280, sharedReels: 390, commentsLiked: 1760 },
        { month: 'Jun', index: 5, likedReels: 1080, likedPosts: 290, sharedReels: 420, commentsLiked: 1980 },
        { month: 'Jul', index: 6, likedReels: 1190, likedPosts: 310, sharedReels: 460, commentsLiked: 2210 },
        { month: 'Aug', index: 7, likedReels: 1120, likedPosts: 295, sharedReels: 440, commentsLiked: 2040 },
        { month: 'Sep', index: 8, likedReels: 860, likedPosts: 224, sharedReels: 310, commentsLiked: 1610 },
        { month: 'Oct', index: 9, likedReels: 970, likedPosts: 255, sharedReels: 330, commentsLiked: 1890 },
        { month: 'Nov', index: 10, likedReels: 1040, likedPosts: 260, sharedReels: 360, commentsLiked: 2050 },
        { month: 'Dec', index: 11, likedReels: 862, likedPosts: 250, sharedReels: 310, commentsLiked: 2350 }
      ],
      peakHour: 23,
      peakWeekday: 6,
      lateNightPct: 14.8,
      morningPct: 13.6,
      weekendPct: 35.1,
      chronotype: 'Bedtime Doomscroller',
      chronotypeEmoji: '🛏️',
      chronotypeBlurb: '"Putting my phone down right after this one" — a nightly work of fiction.',
      busiestDay: { date: '2026-07-19', likedReels: 142, sharedReels: 48, commentsLiked: 203, total: 393 },
      longestStreakDays: 68,
      longestSession: { startTs: 1784502000, endTs: 1784511120, durationMinutes: 152, actions: 168 },
      topSessions: [
        { startTs: 1784502000, endTs: 1784511120, durationMinutes: 152, actions: 168 },
        { startTs: 1789167600, endTs: 1789175160, durationMinutes: 126, actions: 134 },
        { startTs: 1775862000, endTs: 1775868480, durationMinutes: 108, actions: 112 },
        { startTs: 1771369200, endTs: 1771374840, durationMinutes: 94, actions: 97 },
        { startTs: 1793487600, endTs: 1793492520, durationMinutes: 82, actions: 84 }
      ],
      sessionsCount: 912,
      sessionsOver60m: 34,
      avgSessionMinutes: 21,
      activeDays: 349,
      firstReelLikeTs: 1767229200,
      lastReelLikeTs: 1797200000
    },
    likeBehavior: {
      viewedCount: 6420,
      likedFromViewedCount: 1218,
      likeRatePct: 18.97,
      verdict: 'Certified Reel Appreciator',
      verdictSub: 'You double-tap roughly 1 in every 5 reels.',
      windowLabel: 'Nov 15 – Dec 14'
    },
    topLikedCreators: [
      { username: 'cat.videos.hq', name: 'Daily Cats', count: 124 },
      { username: 'late.night.memes', name: 'Late Night Memes', count: 98 },
      { username: 'coffee.at.3am', name: 'Coffee At 3AM', count: 87 },
      { username: 'padel.brain', name: 'Padel Brain', count: 72 },
      { username: 'tiny.kitchen.chaos', name: 'Tiny Kitchen', count: 61 },
      { username: 'running.excuses', name: 'Running Excuses', count: 54 }
    ],
    topViewedCreators: [
      { username: 'midnight.cinema', name: 'Midnight Cinema', count: 42 },
      { username: 'cat.videos.hq', name: 'Daily Cats', count: 38 },
      { username: 'speedrun.fails', name: 'Speedrun Fails', count: 31 },
      { username: 'padel.brain', name: 'Padel Brain', count: 27 },
      { username: 'fake.podcasts', name: 'Fake Podcasts', count: 24 },
      { username: 'espresso.snobs', name: 'Espresso Snobs', count: 21 }
    ],
    topNoLikeCreator: { username: 'unhinged.diy', name: 'Unhinged DIY', count: 26 },
    topCommentSectionCreators: [
      { username: 'chaos.comments', name: 'chaos.comments', count: 24 },
      { username: 'hot.take.daily', name: 'hot.take.daily', count: 19 },
      { username: 'cat.videos.hq', name: 'cat.videos.hq', count: 14 },
      { username: 'padel.brain', name: 'padel.brain', count: 11 }
    ],
    topHashtags: [
      { tag: 'funny', count: 512 },
      { tag: 'running', count: 384 },
      { tag: 'padel', count: 342 },
      { tag: 'memes', count: 298 },
      { tag: 'coffee', count: 244 },
      { tag: 'relatable', count: 219 },
      { tag: 'cats', count: 185 },
      { tag: 'travel', count: 162 },
      { tag: 'gaming', count: 148 },
      { tag: 'cooking', count: 119 }
    ],
    topTopics: ['funny', 'running', 'padel', 'memes', 'coffee'],
    topRepeatVideo: {
      url: 'https://www.instagram.com/',
      owner: 'coffee.at.3am',
      caption: 'Me explaining why an espresso at 11 PM actually helps me focus…',
      count: 7
    },
    topRepeatVideos: [
      { url: 'https://www.instagram.com/', owner: 'coffee.at.3am', caption: 'Me explaining why an espresso at 11 PM actually helps me focus…', count: 7 },
      { url: 'https://www.instagram.com/', owner: 'padel.brain', caption: 'POV: your partner yells "MINE" and misses completely', count: 5 },
      { url: 'https://www.instagram.com/', owner: 'cat.videos.hq', caption: 'Orange cat discovers a mirror for the first time', count: 4 }
    ],
    topCommentDramaReel: {
      url: 'https://www.instagram.com/',
      owner: 'hot.take.daily',
      caption: 'Hot take: pineapple on pizza isn’t even top 5 worst toppings',
      count: 24
    },
    topCommentDramaReels: [
      { url: 'https://www.instagram.com/', owner: 'hot.take.daily', caption: 'Hot take: pineapple on pizza isn’t even top 5 worst toppings', count: 24 },
      { url: 'https://www.instagram.com/', owner: 'padel.brain', caption: 'Is this lob in or out?? Frame by frame debate', count: 18 },
      { url: 'https://www.instagram.com/', owner: 'running.excuses', caption: 'Zone 2 pacing really means walking with confidence', count: 15 }
    ],
    topStoryLikedFriends: [
      { username: 'sam.b', name: 'Sam B', count: 64 },
      { username: 'maya.k', name: 'Maya K', count: 51 },
      { username: 'diego.r', name: 'Diego R', count: 38 }
    ],
    mostSharedCreatorsInDms: [
      { username: 'cat.videos.hq', name: 'cat.videos.hq', count: 142 },
      { username: 'late.night.memes', name: 'late.night.memes', count: 118 },
      { username: 'padel.brain', name: 'padel.brain', count: 92 }
    ],
    topReelBuddies: [
      { name: 'Sam B', isGroup: false, sentReels: 1890, receivedReels: 1620, totalReels: 3510, totalMessages: 9420,
        myMessages: 4180, theirMessages: 5240, longestStreakDays: 68, activeDaysTogether: 318,
        busiestDay: '2026-07-19', busiestDayCount: 171,
        myPeakHour: 23, theirPeakHour: 21, myLateNightPct: 18, theirLateNightPct: 9,
        fasterReplier: 'them', myMedianReplyMin: 4.5, theirMedianReplyMin: 3.1 },
      { name: 'Maya K', isGroup: false, sentReels: 1120, receivedReels: 980, totalReels: 2100, totalMessages: 6180 },
      { name: 'Weekend Chaos', isGroup: true, sentReels: 540, receivedReels: 680, totalReels: 1220, totalMessages: 4100 },
      { name: 'Diego R', isGroup: false, sentReels: 480, receivedReels: 360, totalReels: 840, totalMessages: 2940 },
      { name: 'Nora V', isGroup: false, sentReels: 290, receivedReels: 250, totalReels: 540, totalMessages: 1920 }
    ],
    biggestDmDumpDay: {
      friendName: 'Sam B',
      direction: 'sent',
      date: '2026-08-14',
      count: 67
    },
    topReactions: [
      { emoji: '❤️', count: 3890 },
      { emoji: '😂', count: 3420 },
      { emoji: '🔥', count: 2180 },
      { emoji: '😮', count: 840 },
      { emoji: '😢', count: 190 },
      { emoji: '😡', count: 90 }
    ],
    topReactionsSent: [
      { emoji: '😂', count: 2110 },
      { emoji: '❤️', count: 1980 },
      { emoji: '🔥', count: 1220 },
      { emoji: '😮', count: 430 }
    ],
    topReactionsReceived: [
      { emoji: '❤️', count: 1910 },
      { emoji: '😂', count: 1310 },
      { emoji: '🔥', count: 960 }
    ],
    selfChatReels: 19,
    topAdvertisers: [
      { username: 'runfast.co', name: 'RunFast Gear', count: 18 },
      { username: 'beanlab', name: 'BeanLab Roasters', count: 14 },
      { username: 'padelpro', name: 'PadelPro Store', count: 11 },
      { username: 'sleepmatte', name: 'SleepMatte', count: 9 }
    ],
    adResistancePct: 98.96,
    topDomains: [
      { domain: 'youtube.com', count: 14 },
      { domain: 'strava.com', count: 11 },
      { domain: 'open.spotify.com', count: 9 },
      { domain: 'github.com', count: 7 }
    ],
    savedCollections: [
      { name: 'recipes i wont cook', privacy: 'Private', updatedTs: 1795000000 },
      { name: 'padel drills', privacy: 'Private', updatedTs: 1794000000 },
      { name: 'trip ideas', privacy: 'Private', updatedTs: 1793000000 },
      { name: 'cats', privacy: 'Private', updatedTs: 1792000000 },
      { name: 'running tips', privacy: 'Private', updatedTs: 1791000000 }
    ],
    recentSearchWords: ['espresso grinder', 'half marathon plan', 'padel grip'],
    dailyActivity: (() => {
      // Generate ~349 days of realistic activity for year 2026
      const days: { date: string, total: number }[] = []
      const start = new Date('2026-01-01')
      for (let i = 0; i < 365; i++) {
        const d = new Date(start.getTime() + i * 86400000)
        const dow = d.getDay()
        const month = d.getMonth()
        // Skip ~16 random quiet days
        if (Math.sin(i * 7.3 + 1.1) > 0.82) continue
        const base = dow === 0 || dow === 6 ? 28 : 18
        const monthBoost = month >= 5 && month <= 7 ? 1.4 : 1
        const total = Math.max(1, Math.round((base + Math.abs(Math.sin(i * 0.37) * 24)) * monthBoost))
        const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0')
        days.push({ date: `${y}-${m}-${day}`, total })
      }
      return days
    })(),
  }

  return {
    ...base,
    archetype: buildArchetype(base),
    storyIds: buildStoryIds(base)
  }
}
