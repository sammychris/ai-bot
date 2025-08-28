/**
 * One-file refactor that integrates a human-like EngagementController
 * Full "Option A": log-normal delays everywhere + rate control
 */


let lastActionDurationMs = 0;
let nextBreakTargetPosts = 0;
let scheduledBreakUntilMs = null;

/* ==========================
   Config (centralized)
   ========================== */
   const engagementConfig = {
    postsPerWindow: 2,          // Max posts per window
    windowDurationMs: 10_000,   // Window duration (ms)
    minPostTimeMs: 5_000,      // Minimum time per post (ms)
    longPauseEvery: [6, 10],    // After how many posts to take long breaks
    longPauseRange: [10_000, 20_000], // Long break duration (ms)
    elementTimeoutMs: 10_000    // Max wait for element
  };
  
  /* ==========================
     Rate control state
     ========================== */
  let postCountInWindow = 0;
  let windowStartTime = Date.now();
  let globalPostCount = 0;
  
  /* ==========================
     Session state & globals
     ========================== */
  const engagedPosts = new Set();
  let engagedCount = 0;
  let repliesSentTracker = 0;
  let totalReplyWords = 0;
  let automationActive = false;
  
  let globalNumPostsToEngage = 1;
  let globalPageSkip = 0;
  let globalSelectedActions = [];
  let globalWordCount = 10;
  let globalReplyStyle = '';
  let globalCustomPrompt = '';
  
  let automationLoopPromise = null;


  let skippedCount = 0;
  // const engagementLimit = 60; // how many posts to engage
  // const skipCount = 10; // how many posts to skip at the start

  let postsSinceLastBreak = 0;
  let nextBreakAfter = randomBetween(6, 12);
  
  /* ==========================
     Timing & Utility functions
     ========================== */
  function getRandomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }
  
  // Basic delay (ms)
  function delayMs(ms) {
    return new Promise(res => setTimeout(res, ms));
  }
  
  
  // Log-normal delay generator (returns ms)
  function logNormalDelay(mean = 8.5, stdev = 0.3) {
    // Use Box-Muller style-ish approximation but simpler: transform uniform -> approx normal
    const u1 = Math.random();
    const u2 = Math.random();
    const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2); // standard normal
    const value = Math.exp(mean + stdev * z0);
    // Clamp reasonable human limits
    return Math.max(200, Math.min(Math.round(value), 20_000));
  }
  
  // Wait for element to appear
  async function waitForElement(selector, timeout = engagementConfig.elementTimeoutMs) {
    const poll = 150;
    let elapsed = 0;
    while (elapsed < timeout) {
      const el = document.querySelector(selector);
      if (el) return el;
      await delayMs(poll);
      elapsed += poll;
    }
    throw new Error(`Element "${selector}" not found in ${timeout}ms`);
  }
  
  /* ==========================
     Mouse / cursor simulation
     ========================== */
  function createFakeCursor() {
    let cursor = document.getElementById('fake-cursor');
    if (cursor) return cursor;
    cursor = document.createElement('div');
    cursor.id = 'fake-cursor';
    cursor.style.position = 'fixed';
    cursor.style.width = '16px';
    cursor.style.height = '24px';
    cursor.style.zIndex = '2147483647';
    cursor.style.pointerEvents = 'none';
    cursor.style.transition = 'transform 0.08s linear';
    cursor.style.backgroundImage = 'url("http://clipart-library.com/images/8TEb5pqGc.png")';
    cursor.style.backgroundSize = 'contain';
    cursor.style.backgroundRepeat = 'no-repeat';
    cursor.style.top = '0';
    cursor.style.left = '0';
    document.body.appendChild(cursor);
    return cursor;
  }
  
  function getRandomDivisor(divisors = [2, 2.5, 3, 3.3, 3.8, 4, 4.4, 4.7, 5, 5.3, 5.5]) {
    return divisors[Math.floor(Math.random() * divisors.length)];
  }
function randomOffset(base, range = 20) {
    return base + (Math.random() * range * 2 - range);
}

function simulateMouseHover(el, clientX, clientY) {
    ['pointerover', 'mouseover', 'mouseenter'].forEach(type => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY }));
    });
}
function simulateMouseOut(el, clientX, clientY) {
    ['pointerout', 'mouseout', 'mouseleave'].forEach(type => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY }));
    });
}

function humanizedScrollTo(el) {
    // ----- Configurable constants -----
    const CONFIG = {
        centerZoneRatio: 0.05,   // 5% of viewport height → "center"
        closeZoneRatio: 0.20,    // 20% → "bit close"
        farZoneRatio: 0.40,      // 40% → "much further"
    
        durationRange: [250, 800],   // ms range for scroll animations
        pauseRange: [200, 1000],     // ms range for pauses between micro-scrolls
        jitterRatio: 0.02,           // random jitter up to ±2% viewport height
        maxScrolls: 5,               // max number of micro-scrolls
        maxAttempts: 8               // prevent infinite correction loops
    };

    // ----- Utility: easing functions -----
    const Easings = {
        easeOutCubic: t => 1 - Math.pow(1 - t, 3)
    };

    // ----- Utility: random helpers -----
    function randomInRange([min, max]) {
        return Math.random() * (max - min) + min;
    }
    function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
    }
    function jitter(viewportHeight) {
    return (Math.random() * 2 - 1) * viewportHeight * CONFIG.jitterRatio;
    }

    // ----- Core: animate scroll by delta -----
    function animateScrollBy(delta, duration, easingFn, callback) {
    const start = window.scrollY;
    const startTime = performance.now();

    function step(now) {
        const elapsed = now - startTime;
        const t = Math.min(elapsed / duration, 1);
        const eased = easingFn(t);
        window.scrollTo(0, start + delta * eased);

        if (t < 1) {
        requestAnimationFrame(step);
        } else if (callback) {
        callback();
        }
    }
    requestAnimationFrame(step);
    }

    // ----- Get offset of element center relative to viewport center -----
    function getOffsetInfo(el) {
    const rect = el.getBoundingClientRect();
    const elementCenter = rect.top + rect.height / 2;
    const viewportHeight = window.innerHeight;
    const viewportCenter = viewportHeight / 2;
    const offset = elementCenter - viewportCenter;
    const absRatio = Math.abs(offset) / viewportHeight;

    return { offset, absRatio, viewportHeight };
    }

    // ----- Decide goal (center, above, below) -----
    function chooseGoal(absRatio) {
    if (absRatio <= CONFIG.centerZoneRatio) {
        return "center";
    } else if (absRatio <= CONFIG.closeZoneRatio) {
        return weightedChoice(["center", "above", "below"], [0.6, 0.2, 0.2]);
    } else if (absRatio <= CONFIG.farZoneRatio) {
        return weightedChoice(["center", "above", "below"], [0.5, 0.25, 0.25]);
    } else {
        return "center"; // force correction
    }
    }

    function weightedChoice(options, weights) {
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < options.length; i++) {
        if (r < weights[i]) return options[i];
        r -= weights[i];
    }
    return options[0]; // fallback
    }

    // ----- Run one humanized scroll -----
    function performScroll(el, attempt, done) {
    const { offset, absRatio, viewportHeight } = getOffsetInfo(el);

    const goal = chooseGoal(absRatio);
    let desiredOffset = 0; // center
    const closePx = viewportHeight * CONFIG.closeZoneRatio * 0.5;

    if (goal === "above") desiredOffset = -closePx;
    if (goal === "below") desiredOffset = closePx;

    desiredOffset += jitter(viewportHeight);

    const delta = offset - desiredOffset;
    const duration = randomInRange(CONFIG.durationRange);

    animateScrollBy(delta, duration, Easings.easeOutCubic, () => {
        setTimeout(() => {
        const { absRatio: newRatio } = getOffsetInfo(el);
        if (newRatio > CONFIG.farZoneRatio && attempt < CONFIG.maxAttempts) {
            performScroll(el, attempt + 1, done);
        } else {
            done();
        }
        }, randomInRange(CONFIG.pauseRange));
    });
    }

    // ----- Main driver -----
    const totalScrolls = randomInt(1, CONFIG.maxScrolls);
    let count = 0;

    function next() {
    if (count < totalScrolls) {
        performScroll(el, 0, () => {
        count++;
        next();
        });
    }
    }

    next();
}
  
  
//   async function simulateMouseMovementToElement(el, options = {}) {
//     if (!el) return;
//     const rect = el.getBoundingClientRect();
//     const fakeCursor = createFakeCursor();
  
//     const targetX = rect.left + rect.width / getRandomDivisor();
//     const targetY = rect.top + rect.height / getRandomDivisor();
  
//     const startX = randomOffset(targetX, 120);
//     const startY = randomOffset(targetY, 80);
  
//     const steps = options.steps || Math.floor(8 + Math.random() * 5); // 8-12
//     // Use logNormalDelay to determine totalDuration (ms) but keep it smaller for movement
//     const totalDuration = Math.max(120, Math.min(1200, logNormalDelay(6.6, 0.35))); // ~400-800 typical
//     const stepDelay = totalDuration / steps;
  
//     for (let i = 0; i <= steps; i++) {
//       const progress = i / steps;
//       const x = startX + (targetX - startX) * progress;
//       const y = startY + (targetY - startY) * progress;
//       fakeCursor.style.transform = `translate(${x}px, ${y}px)`;
//       const moveEvent = new MouseEvent('mousemove', {
//         bubbles: true, cancelable: true, clientX: Math.round(x), clientY: Math.round(y)
//       });
//       document.dispatchEvent(moveEvent);
//       await delayMs(stepDelay);
//     }
  
//     // final hover events
//     simulateMouseHover(el, Math.round(targetX), Math.round(targetY));
//     // leave after a short log-normal pause
//     setTimeout(() => simulateMouseOut(el, Math.round(targetX), Math.round(targetY)), Math.max(300, Math.min(2000, logNormalDelay(6, 0.3))));
//   }



  async function simulateMouseMovementToElement(el, options = {}) {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const fakeCursor = createFakeCursor();
  
    // 🎯 Aim for inside element, not exact center
    const targetX = rect.left + rect.width / getRandomDivisor();
    const targetY = rect.top + rect.height / getRandomDivisor();
  
    // 🎯 Start further away, like coming in from outside
    const startX = randomOffset(targetX, 200);
    const startY = randomOffset(targetY, 120);
  
    const steps = options.steps || Math.floor(10 + Math.random() * 6); // 10–16 steps
    const totalDuration = Math.max(200, Math.min(1200, logNormalDelay(6.6, 0.35)));
    const stepDelay = totalDuration / steps;
  
    for (let i = 0; i <= steps; i++) {
      const progress = i / steps;
  
      // 🎯 Overshoot curve
      let x = startX + (targetX - startX) * progress;
      let y = startY + (targetY - startY) * progress;
      if (i === steps - 1) { 
        x += randomOffset(0, 8); 
        y += randomOffset(0, 6); 
      }
  
      fakeCursor.style.transform = `translate(${x}px, ${y}px)`;
      document.dispatchEvent(new MouseEvent('mousemove', {
        bubbles: true, cancelable: true, clientX: Math.round(x), clientY: Math.round(y)
      }));
      await delayMs(stepDelay);
    }
  
    // final hover
    simulateMouseHover(el, Math.round(targetX), Math.round(targetY));
  }
  
  
  /* ==========================
     Click & typing helpers (use log-normal delays)
     ========================== */
  async function simulateClick(element) {
    if (!element) {
      console.log("⚠️ simulateClick: element not found");
      return;
    }
    await simulateMouseMovementToElement(element);
    // small log-normal pause before click
    await delayMs(Math.max(60, Math.min(800, logNormalDelay(6.8, 0.3))));
    const ev = new MouseEvent('click', { view: window, bubbles: true, cancelable: true, buttons: 1 });
    element.dispatchEvent(ev);
  }
  
  /**
   * typing uses per-character log-normal-ish delays (clamped)
   */
  async function typeIntoContentEditable(text) {
    const contentEditable = document.querySelector('[contenteditable="true"]');
    if (!contentEditable) {
      console.log("⚠️ Contenteditable input not found.");
      return false;
    }
    contentEditable.focus();
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      // occasional thinking pause
      if (Math.random() < 0.05) {
        const pauseMs = Math.max(200, Math.min(1200, logNormalDelay(6.2, 0.4)));
        console.log(`💭 Thinking pause ${pauseMs}ms`);
        await delayMs(pauseMs);
      }
      // occasional mistype
      if (Math.random() < 0.03) {
        const wrongChar = String.fromCharCode(97 + Math.floor(Math.random() * 26));
        document.execCommand("insertText", false, wrongChar);
        await delayMs(Math.max(40, Math.min(250, logNormalDelay(5.2, 0.4))));
        document.execCommand("delete", false, null);
        console.log(`🤦 Mistyped '${wrongChar}', deleted`);
      }
      document.execCommand("insertText", false, char);
      // per-char delay (small)
      await delayMs(Math.max(20, Math.min(300, logNormalDelay(5.7, 0.35))));
    }
    console.log(`✅ Done typing: "${text}"`);
    return true;
  }
  
  /* ==========================
     AI & Grok helpers (unchanged logic but paced)
     ========================== */
  async function requestAiGeneration(type, text, wordCount, replyStyle, customPrompt) {
    try {
      const payload = { type, text };
      if (type === "generateReply" || type === "generateQuote") {
        payload.wordCount = wordCount;
        payload.replyStyle = replyStyle;
        payload.customPrompt = customPrompt;
      }
      const response = await chrome.runtime.sendMessage(payload);
      return response;
    } catch (error) {
      console.error(`❌ Error requesting AI generation for type ${type}:`, error);
      return { status: "error", message: `AI request failed: ${error.message}` };
    }
  }
  
  async function generateAiReply(rawText) {
    if (!rawText) {
      console.log("No text to analyze for AI. Using fallback reply.");
      return "Hello from the automation bot! 👋🤖 (No text found)";
    }
    console.log("Requesting AI generated reply for:", rawText.substring(0, 100) + "...");
    const response = await requestAiGeneration("generateReply", rawText, globalWordCount, globalReplyStyle, globalCustomPrompt);
    if (response && response.status === "success" && response.text) {
      console.log("Received AI generated reply:", response.text);
      return response.text;
    } else {
      console.log("⚠️ Failed to get AI generated reply:", response?.message || "No response.");
      return "Hello from the automation bot! 👋🤖 (AI unavailable)";
    }
  }
  
  function hasMedia(postElement) {
    const hasImage = postElement.querySelector('[data-testid="tweetPhoto"] img') ||
                     postElement.querySelector('img[src*="pbs.twimg.com/media/"]');
    const hasVideo = postElement.querySelector('video') ||
                     postElement.querySelector('iframe[src*="youtube.com/embed"]');
    return hasImage || hasVideo;
  }
  
  async function getGrokTextContent(postElement) {
    console.log("Post might contain media. Attempting to click Grok actions button and analyze.");
    if (window.innerWidth <= 1024) return null;
    const grokButton = postElement.querySelector('button[aria-label="Grok actions"]');
    if (!grokButton) {
      console.log("⚠️ Grok actions button not found for post with media.");
      return null;
    }
    await simulateClick(grokButton);
    // wait for grok drawer text
    try {
      const grokText = await new Promise((resolve, reject) => {
        const checkInterval = setInterval(() => {
          const grokDrawer = document.querySelector('div[data-testid="GrokDrawer"]');
          if (grokDrawer) {
            const textElement = grokDrawer.querySelector('div[dir="ltr"] ul[dir="ltr"]');
            const textCompleted = grokDrawer.querySelector('button[aria-label="Regenerate"]');
            if (textElement && textElement.innerText.trim() !== '' && textCompleted) {
              clearInterval(checkInterval);
              resolve(textElement.innerText.trim());
              return;
            }
          }
        }, 500);
        setTimeout(() => {
          clearInterval(checkInterval);
          reject(new Error("Grok analysis text not found within 30 seconds."));
        }, 30_000);
      });
      const collapseButton = document.querySelector('button[aria-label="Collapse"]');
      if (collapseButton) {
        await simulateClick(collapseButton);
        await delayMs(Math.max(200, Math.min(800, logNormalDelay(6.2, 0.3))));
      }
      return grokText;
    } catch (e) {
      console.error("⚠️ Error while waiting for Grok text:", e.message);
      return null;
    }
  }
  
  /* ==========================
     Status update helper
     ========================== */
function sendStatusUpdate() {
  try {
    const rateData = {
      postsThisWindow: postCountInWindow,
      maxPostsPerWindow: engagementConfig.postsPerWindow,
      windowResetTimeMs: windowStartTime + engagementConfig.windowDurationMs,
      nextBreakInPosts: Math.max(0, nextBreakTargetPosts - globalPostCount),
      scheduledBreakUntilMs: scheduledBreakUntilMs, // may be null
      lastActionDurationMs: lastActionDurationMs
    };

    chrome.runtime.sendMessage({
      type: "updateStatus",
      engagedPosts: engagedCount,
      repliesSent: repliesSentTracker,
      avgWordCount: repliesSentTracker > 0 ? Math.round(totalReplyWords / repliesSentTracker) : 0,
      rateData: rateData
    }, function(response){ /* optional callback */ });
  } catch (error) {
    console.error("Error sending status update:", error);
  }
}

  
  /* ==========================
     Action functions (wrapped to use log-normal delays)
     ========================== */
  function clickFunction(actionName) {
    return async function (postElement) {
      // wait for button within post (use querySelector scoping)
      const btn = postElement.querySelector(`button[data-testid="${actionName}"]`);
      if (btn) {
        await delayMs(Math.max(150, Math.min(900, logNormalDelay(6.6, 0.35))));
        await simulateClick(btn);
        console.log(`✅ ${actionName} button clicked.`);
        return true;
      } else {
        console.log(`⚠️ ${actionName} button not found for this post.`);
        return false;
      }
    };
  }
  const LikeFunction = clickFunction("like");
  const BookmarkFunction = clickFunction("bookmark");
  
  async function RetweetFunction(postElement) {
    const success = await clickFunction("retweet")(postElement);
    if (success) {
      await delayMs(Math.max(300, Math.min(1200, logNormalDelay(6.4, 0.4))));
      const confirmBtn = document.querySelector(`div[data-testid="retweetConfirm"]`);
      if (confirmBtn) {
        await simulateClick(confirmBtn);
        console.log("🔁 Reposted (confirmed).");
      } else {
        console.log("⚠️ Repost confirmation button not found in modal.");
      }
    }
  }
  
  async function ReplyFunction(postElement) {
    let rawPostText = "";
    let allPosts = null;
  
    if (hasMedia(postElement)) {
      rawPostText = await getGrokTextContent(postElement);

      if (!rawPostText) rawPostText = postElement.innerText.trim();

    } else {
      rawPostText = postElement.innerText.trim();
    }
  
    if (!rawPostText) return null;
  
    const success = await clickFunction("reply")(postElement);
    if (!success) return null;
  
    const aiReply = await generateAiReply(rawPostText);
  
    // wait for composer to open
    await delayMs(Math.max(900, Math.min(2500, logNormalDelay(8.8, 0.35))));
  
    const typedSuccessfully = await typeIntoContentEditable(aiReply);
    if (!typedSuccessfully) {
      console.log("⚠️ Failed to type into contenteditable. Aborting reply.");
      return null;
    }
  
    await delayMs(Math.max(300, Math.min(1200, logNormalDelay(6.2, 0.35))));
    const sendReplyButton = document.querySelector('button[data-testid="tweetButton"]');
    if (!sendReplyButton) return null;
    await simulateClick(sendReplyButton);
    console.log("✅ Reply sent!");
  
    repliesSentTracker++;
    totalReplyWords += aiReply.split(/\s+/).filter(w => w.length > 0).length;
    sendStatusUpdate();
    return allPosts;
  }
  
  async function QuoteFunction(postElement) {
    const success = await clickFunction("retweet")(postElement);
    if (success) {
      await delayMs(Math.max(900, Math.min(2500, logNormalDelay(7.2, 0.35))));
      const quotePostOption = document.querySelector(`a[href="/compose/post"]`);
      if (quotePostOption) {
        await simulateClick(quotePostOption);
        console.log("✅ 'Quote Post' option clicked.");
        await delayMs(Math.max(900, Math.min(2500, logNormalDelay(7, 0.35))));
  
        const rawPostText = postElement.innerText.trim();
        const aiReply = await generateAiReply(rawPostText);
        const typedSuccessfully = await typeIntoContentEditable(aiReply);
        if (!typedSuccessfully) { console.log("⚠️ Failed to type into contenteditable. Aborting reply."); return; }
        const sendQuoteButton = document.querySelector('button[data-testid="tweetButton"]');
        if (!sendQuoteButton) { console.log("⚠️ Send reply button not found after typing."); return; }
        await simulateClick(sendQuoteButton);
        console.log("✅ QuoteReply sent!");
        repliesSentTracker++;
        totalReplyWords += aiReply.split(/\s+/).filter(w => w.length > 0).length;
        sendStatusUpdate();
      } else {
        console.log("⚠️ 'Quote Post' option button not found in the retweet dialog.");
      }
    } else {
      console.log("⚠️ Failed to click the initial retweet button to start quote process.");
    }
  }
  
  async function ShareFunction(postElement) {
    const button = postElement.querySelector('button[aria-label="Share post"]');
    if (button) {
      await delayMs(Math.max(300, Math.min(1200, logNormalDelay(6.4, 0.35))));
      await simulateClick(button);
      console.log("✅ Share button clicked.");
      await delayMs(Math.max(500, Math.min(1400, logNormalDelay(6.0, 0.3))));
      const copyLinkBtn = document.querySelectorAll('div[data-testid="Dropdown"] [role="menuitem"]')[0];
      if (copyLinkBtn) {
        await delayMs(Math.max(300, Math.min(1200, logNormalDelay(6.1, 0.35))));
        await simulateClick(copyLinkBtn);
        console.log("🔗 Link copied.");
      } else {
        console.log("⚠️ Copy link button not found in share modal. DOM might have changed.");
      }
    } else {
      console.log("⚠️ Share button not found for this post.");
    }
  }
  
  /* ==========================
     Engagement sequence & rate control
     ========================== */

async function engageWithPostSequence(postElement, globalSelectedActions, automotive) {
    try {
      // 1. Scroll into view
      humanizedScrollTo(postElement);
      await delayMs(Math.max(600, Math.min(3000, logNormalDelay(8.2, 0.35))));

     // 2. Purposeful hover
      // await maybeHoverBeforeAction(postElement);
  
      // 3. Simulate reading / attention
      // await delayMs(Math.max(800, Math.min(6000, logNormalDelay(9.0, 0.38))));

      // 4. Occasional exploration
      // await occasionalExploration();

      // 5. Action (click/like/comment/etc.)
      for (const action of globalSelectedActions) {
        if (!automotive) break;
        // await maybeHoverBeforeAction(postElement);

        switch (action) {
          case 'like': await LikeFunction(postElement);
            break;
          case 'repost': await RetweetFunction(postElement);
            break;
          case 'quote': await QuoteFunction(postElement);
            break;
          case 'reply':
            await delayMs(Math.max(400, Math.min(1400, logNormalDelay(7.0, 0.33))));
            await ReplyFunction(postElement);
            break;
          case 'bookmark': await BookmarkFunction(postElement);
            break;
          case 'share': await ShareFunction(postElement);
            break;
          default:
            console.log(`⚠️ Unrecognized action: ${action}`);
        }

        if (!automotive) break;
        // short after-action pause
        await delayMs(Math.max(200, Math.min(700, logNormalDelay(6.0, 0.3))));
      }  
      // 6. Micro pause before moving on
      await delayMs(Math.max(400, Math.min(2500, logNormalDelay(6.5, 0.33))));
      return 'result';
    } catch (err) {
      console.warn(`⚠️ Engagement failed: ${err?.message || err}`);
      return null;
    }
}
  
  
  async function engagePostWithRateControl(postElement, actionName, actionFunction) {
    const startTime = Date.now();
    await engageWithPostSequence(postElement, actionFunction);
    const actualDuration = Date.now() - startTime;

    // lastActionDurationMs = actualDuration;
  
    // Ensure minimum per-post time
    // if (actualDuration < engagementConfig.minPostTimeMs) {
    //   const padding = engagementConfig.minPostTimeMs - actualDuration;
    //   console.log(`⏳ Padded ${padding}ms to meet minimum post time`);
    //   await delayMs(padding);
    // }
  
    // Window counting
    // postCountInWindow++;
    // globalPostCount++;
  
    // if postsPerWindow reached, wait remaining window duration
    // if (postCountInWindow >= engagementConfig.postsPerWindow) {
    //   const timeUsed = Date.now() - windowStartTime;
    //   const remaining = engagementConfig.windowDurationMs - timeUsed;
    //   if (remaining > 0) {
    //     console.log(`🧱 Rate limit hit. Waiting ${remaining}ms`);
    //     await delayMs(remaining);
    //   }
    //   postCountInWindow = 0;
    //   windowStartTime = Date.now();
    // }
  
    // Long pause after some number of global posts
    // const [minBreak, maxBreak] = engagementConfig.longPauseEvery;
    // if (globalPostCount % getRandomInt(minBreak, maxBreak) === 0) {
    //   const [minPause, maxPause] = engagementConfig.longPauseRange;
    //   const pauseTime = getRandomInt(minPause, maxPause);
    //   console.log(`💤 Long pause of ${pauseTime}ms`);
    //   await delayMs(pauseTime);
    // }
  }
  

  async function maybeHoverBeforeAction(post) {
    if (Math.random() < 0.6) {
      await simulateMouseMovementToElement(post);
      await delayMs(Math.max(400, Math.min(1600, logNormalDelay(6.5, 0.33))));
    }
  }
  

async function occasionalExploration(extraTargets = []) {
    if (Math.random() < 0.25 && extraTargets.length > 0) { // 25% chance
        const target = extraTargets[Math.floor(Math.random() * extraTargets.length)];
        await simulateMouseMovementToElement(target);
        await delayMs(Math.max(800, Math.min(3000, logNormalDelay(7.8, 0.35))));
    }
}
  


function checkAutomationStatus(automationActive, engagedCount, globalNumPostsToEngage) {
  // If user stopped the automation
  if (!automationActive) {
    console.log("Automation stopped by user.");
    chrome.runtime.sendMessage({
      type: "automationComplete",
      status: "stopped",
      message: "Automation stopped."
    }).catch(e => console.error(e));
    return false; // stop further execution
  }

  // If engagement target reached
  if (engagedCount >= globalNumPostsToEngage) {
    console.log(`Automation finished: Target (${globalNumPostsToEngage}) reached. Engaged with ${engagedCount} posts.`);
    chrome.runtime.sendMessage({
      type: "automationComplete",
      status: "success",
      message: `Automation complete! Engaged with ${engagedCount} posts.`
    }).catch(e => console.error(e));
    return false; // stop further execution
  }
  // Continue automation
  return true;
}



function getValidPosts(allPosts, myUsername) {
  function isUsernameInText(username, text) {
    const escapedUsername = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`\\b${escapedUsername}\\b`, 'i');
    return pattern.test(text);
  }

  return Array.from(allPosts).filter(post => {
    // const tweetTextEl = post.querySelector('[data-testid="tweetText"]');
    // const fallbackIdentifier = tweetTextEl?.innerText?.trim();
    const authorText = post?.innerText || "";

    const isAlreadyEngaged = engagedPosts.has(post);
    const isMine = isUsernameInText(myUsername, authorText);

    if (!isAlreadyEngaged && !isMine) {
      engagedPosts.add(post);
      return true;
    }

    return false;
  });
}




async function engagePostsRecursively() {
  if (!automationEnabled) return; // Exit if stopped

  const allPosts = document.querySelectorAll(".post");
  const validPosts = getValidPosts(allPosts, "@SammyChris41091");

  if (validPosts.length === 0) {
    console.log("No more valid posts. Stopping.");
    return;
  }

  for (const post of validPosts) {
    if (!automationEnabled) return; // Double-check inside loop
    await engageWithPost(post);
  }

  await waitForNewPosts(); // Or use MutationObserver for dynamic detection
  engagePostsRecursively(); // Recurse
}


async function processPosts(automationEnabled) {
  if (!automationEnabled) return;
  const posts = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
  const validPosts = getValidPosts(posts, "@SammyChris41091");
  // const posts = Array.from(document.querySelectorAll('[data-testid="cellInnerDiv"]')).filter(p => !engagedPosts.has(p));
  
  if (validPosts.length === 0) {
    console.log("No more valid posts. Stopping.");
    return;
  }
  console.log({posts})
  // if (!checkAutomationStatus(automationActive, engagedCount, globalNumPostsToEngage)) {
  //   console.log("Automation stopped... ")
  //   return; // exits early if automation stopped or finished
  // }
  for (const post of posts) {
      if (!automationEnabled) return; // Double-check inside loop
      if (engagedCount >= (globalNumPostsToEngage - globalPageSkip)) {
          console.log("✅ Engagement limit reached.");
          return;
      }

      if (skippedCount < globalPageSkip) {
          skippedCount++;
          engagedPosts.add(post);
          post.scrollIntoView({ behavior: "smooth", block: "center" });
          await delay(2000);
          continue;
      }

      // await maybeHoverBeforeAction(post);
      // await engagePostWithRateControl(post, 'like', LikeFunction);

      // await engagePostWithRateControl(post, 'reply', ReplyFunction);

      await engageWithPostSequence(post, globalSelectedActions, automationActive);
      // await engagePost(post);
      engagedPosts.add(post);
      engagedCount++;
      sendStatusUpdate();

      await delay(randomBetween(3000, 7000));
  }

  window.scrollBy({ top: 800, behavior: 'smooth' });
  await delay(randomBetween(2000, 5000));
  await processPosts(); // recursive call for continuous scrolling
}





  /* ==========================
     Main automation flow
     ========================== */
async function startAutomationLoop(numPostsToEngage, pageSkip, selectedActions, wordCount, replyStyle, customPrompt) {
    // schedule the first break target (deterministic until it fires)
    nextBreakTargetPosts = globalPostCount + getRandomInt(engagementConfig.longPauseEvery[0], engagementConfig.longPauseEvery[1]);
    scheduledBreakUntilMs = null;

    automationActive = true;
    engagedPosts.clear();
    engagedCount = 0;
    repliesSentTracker = 0;
    totalReplyWords = 0;
    sendStatusUpdate();
  
    globalNumPostsToEngage = numPostsToEngage;
    globalPageSkip = pageSkip;
    globalSelectedActions = selectedActions;
    globalWordCount = wordCount;
    globalReplyStyle = replyStyle;
    globalCustomPrompt = customPrompt;
  
    // initial page skips
    // if (globalPageSkip > 0) {
    //   console.log(`Performing initial page skips: ${globalPageSkip} times.`);
    //   for (let i = 0; i < globalPageSkip; i++) {
    //     if (!automationActive) break;
    //     window.scrollBy(0, window.innerHeight * 0.8);
    //     console.log(`Scrolled down ${i + 1} of ${globalPageSkip} pages.`);
    //     await delayMs(Math.max(800, Math.min(3000, logNormalDelay(8.0, 0.35))));
    //   }
    //   if (!automationActive) {
    //     chrome.runtime.sendMessage({ type: "automationComplete", status: "stopped", message: "Automation stopped during initial page skips." }).catch(e => console.error(e));
    //     return;
    //   }
    //   console.log("Initial page skips complete. Starting post engagement.");
    // }

    // await processPosts(automationActive);
  
    async function processPostsRecursively() {
      if (!automationActive) {
        console.log("Automation stopped by user.");
        chrome.runtime.sendMessage({ type: "automationComplete", status: "stopped", message: "Automation stopped." }).catch(e => console.error(e));
        return;
      }
      
      const posts = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
      const validPosts = getValidPosts(posts, "@SammyChris41091");

      if (validPosts.length === 0) {
        console.log("No more valid posts. Stopping.");
        return;
      }

      // if (engagedCount >= engageTarget) {
      //     console.log(`✅ Automation finished. Target (${globalNumPostsToEngage}) processed: Skipped ${skippedCount}, engaged ${engagedCount}.`);
      //     chrome.runtime.sendMessage({
      //         type: "automationComplete",
      //         status: "success",
      //         message: `Automation complete! Skipped ${skippedCount}, engaged ${engagedCount}.`
      //     }).catch(e => console.error(e));
      //     automationActive = false;
      //     return;
      // }

  
    //   if ((engagedCount + skippedCount) >= globalNumPostsToEngage) {
    //     console.log(`✅ Automation finished. Target (${globalNumPostsToEngage}) reached. Skipped ${skippedCount}, engaged ${engagedCount}.`);
    //     chrome.runtime.sendMessage({
    //         type: "automationComplete",
    //         status: "success",
    //         message: `Automation complete! Skipped ${skippedCount}, engaged ${engagedCount}.`
    //     }).catch(e => console.error(e));
    //     automationActive = false;
    //     return;
    // }    
  
      const initialEngagedCountForLoop = engagedCount;
      // let currentPosts = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));

      // console.log({currentPosts})
  
      for (const post of validPosts) {
        if (!automationActive) break;

        // const tweetTextEl = post.querySelector('[data-testid="tweetText"]');
        // const fallbackIdentifier = tweetTextEl?.innerText?.trim();
        // if (!fallbackIdentifier || engagedPosts.has(fallbackIdentifier)) {
        //   continue;
        // }

        if (engagedCount >= globalNumPostsToEngage - globalPageSkip) {
            console.log(`✅ Automation finished. Target (${globalNumPostsToEngage}) processed: Skipped ${skippedCount}, engaged ${engagedCount}.`);
            // chrome.runtime.sendMessage({
            //     type: "automationComplete",
            //     status: "success",
            //     message: `Automation complete! Skipped ${skippedCount}, engaged ${engagedCount}.`
            // }).catch(e => console.error(e));
            automationActive = false;
            return;
        }


        const rawPostText = post.innerText?.trim();
        // Handle skipping logic
        if (skippedCount < globalPageSkip) {
          console.log(`⏭️ Skipping post ${skippedCount + 1} of ${globalPageSkip}`);
          skippedCount++;
          engagedPosts.add(post);
          post.scrollIntoView({ behavior: "smooth", block: "center" });
          await delay(2000);
          continue;
        }
  
        // Human-like pause before engaging this post (skip for the first)
        if (engagedCount > 0) {
          const pause = Math.max(400, Math.min(4000, logNormalDelay(7.2, 0.4)));
          console.log(`⏳ Waiting before next post: ${pause}ms`);
          await delayMs(pause);
          if (Math.random() < 0.1) {
            const longShortBreak = Math.max(3000, Math.min(15000, logNormalDelay(8.6, 0.4)));
            console.log(`⏸️ Taking a short/random break for ${longShortBreak}ms`);
            await delayMs(longShortBreak);
          }
        }

        await engageWithPostSequence(post, globalSelectedActions, automationActive);
        engagedPosts.add(post);
        engagedCount++;
        sendStatusUpdate();
  
        if (engagedCount < globalNumPostsToEngage) {
          // small break before next post
          await delayMs(Math.max(400, Math.min(900, logNormalDelay(7.0, 0.35))));
        }
      }
  
      // If no progress, scroll to load more posts
      if (automationActive && engagedCount < globalNumPostsToEngage && engagedCount === initialEngagedCountForLoop) {
        console.log("Scrolling down to load more posts...");
        // window.scrollBy(0, window.innerHeight * 0.8);
        // await delayMs(Math.max(800, Math.min(3000, logNormalDelay(8.0, 0.35))));
        // const updatedPosts = document.querySelectorAll('article[data-testid="tweet"]');

        // cconsole.log({updatedPosts})

        // if (updatedPosts.length > currentPosts.length) {
          console.log("🆕 New posts found. Continuing...");
          await processPostsRecursively();
        // } else {
        //   console.log("❌ No new posts found after scroll. Ending.");
        //   automationActive = false;
        // }
      } else if (automationActive && engagedCount < globalNumPostsToEngage) {
        await processPostsRecursively();
      }
  
      // Final checks
      if (!automationActive || engagedCount >= globalNumPostsToEngage) {
        if (automationActive) {
          chrome.runtime.sendMessage({ type: "automationComplete", status: "success", message: `Automation complete! Engaged with ${engagedCount} posts.` }).catch(e => console.error(e));
        }
        automationActive = false;
      } else if (engagedCount === initialEngagedCountForLoop && currentPosts.length > 0 && engagedCount < globalNumPostsToEngage) {
        chrome.runtime.sendMessage({ type: "automationComplete", status: "success", message: `Automation complete. Engaged with ${engagedCount} posts.` }).catch(e => console.error(e));
        automationActive = false;
      }
    }
  
    automationLoopPromise = processPostsRecursively();
  }
  
  /* ==========================
     Message listener from extension
     ========================== */
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "startAutomation") {
      console.log("Content script received START request.");
      globalNumPostsToEngage = request.numPosts;
      globalPageSkip = request.pageSkip;
      globalSelectedActions = request.selectedActions;
      globalWordCount = request.wordCount;
      globalReplyStyle = request.replyStyle;
      globalCustomPrompt = request.customPrompt;
  
      if (!automationActive) {
        startAutomationLoop(globalNumPostsToEngage, globalPageSkip, globalSelectedActions, globalWordCount, globalReplyStyle, globalCustomPrompt);
        sendResponse({ status: "success", message: "Automation started." });
      } else {
        sendResponse({ status: "error", message: "Automation is already running." });
      }
    } else if (request.action === "stopAutomation") {
      console.log("Content script received STOP request.");
      automationActive = false;
      sendResponse({ status: "stopped", message: "Automation stop signal received." });
    }
    return true;
  });
  






  
  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function randomBetween(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function calculateReadingTime(text) {
    const words = text.split(/\s+/).length;
    const wpm = randomBetween(140, 220);
    const minutes = words / wpm;
    return Math.min(8000, Math.max(2000, Math.floor(minutes * 60000)));
}

async function waitForElement(selector, timeout = randomBetween(30000, 60000)) {
    const startTime = Date.now();
    while (Date.now() - startTime < timeout) {
        const el = document.querySelector(selector);
        if (el) return el;
        await delay(randomBetween(1000, 4000));
    }
    return null;
}

async function maybeTakeBreak() {
    postsSinceLastBreak++;
    if (postsSinceLastBreak >= nextBreakAfter) {
        const breakDuration = randomBetween(30000, 90000);
        console.log(`Taking break for ${Math.round(breakDuration / 1000)}s`);
        await delay(breakDuration);
        postsSinceLastBreak = 0;
        nextBreakAfter = randomBetween(6, 12);
    }
}

async function simulateMisclickAndRecover(button) {
    const rect = button.getBoundingClientRect();
    const offsetX = randomBetween(-15, 15);
    const offsetY = randomBetween(-15, 15);
    const fakeX = rect.left + offsetX;
    const fakeY = rect.top + offsetY;

    button.dispatchEvent(new MouseEvent("click", {
        bubbles: true,
        clientX: fakeX,
        clientY: fakeY
    }));
    await delay(randomBetween(1000, 2000));
    button.click();
}

async function engagePost(post) {
    const text = post.innerText || "";
    await delay(calculateReadingTime(text));

    const likeBtn = post.querySelector('[data-testid="like"]');
    const retweetBtn = post.querySelector('[data-testid="retweet"]');
    const replyBtn = post.querySelector('[data-testid="reply"]');

    if (!likeBtn || !retweetBtn || !replyBtn) {
        console.warn("Essential buttons not found. Skipping post.");
        return;
    }

    // Backscroll simulation
    if (engagedCount % randomBetween(10, 15) === 0) {
        window.scrollBy({ top: -randomBetween(200, 500), behavior: 'smooth' });
        await delay(randomBetween(2000, 4000));
    }

    // Like
    await simulateMisclickAndRecover(likeBtn);
    await delay(randomBetween(800, 2000));

    // Retweet
    await simulateMisclickAndRecover(retweetBtn);
    const confirmBtn = await waitForElement('[data-testid="retweetConfirm"]');
    if (confirmBtn) confirmBtn.click();
    await delay(randomBetween(800, 2000));

    // Reply (comment text entry handled externally)
    await simulateMisclickAndRecover(replyBtn);
    await delay(randomBetween(1000, 2000));

    await maybeTakeBreak();
}