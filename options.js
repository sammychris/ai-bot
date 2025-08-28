// popup.js — cleaned & fixed: conditional status-panel display, stop/restart, persistent completion message

document.addEventListener('DOMContentLoaded', () => {
  // UI elements
  const settingsPanel = document.getElementById('settings-panel');
  const statusPanel   = document.getElementById('status-panel');
  const startButton   = document.getElementById('startButton');
  const stopButton    = document.getElementById('stopButton');
  const saveSettingsButton = document.getElementById('saveSettingsButton');
  const closeButtonStatus  = document.getElementById('closeButtonStatus');
  const messageDiv    = document.getElementById('message');

  const numPostsInput = document.getElementById('numPosts');
  const pageSkipInput = document.getElementById('pageSkipInput');
  const wordCountSlider = document.getElementById('wordCountSlider');
  const wordCountValueSpan = document.getElementById('wordCountValue');
  const customPromptInput = document.getElementById('customPrompt');
  const replyStyleSelect = document.getElementById('replyStyleSelect');
  const replyStyleTooltip = document.getElementById('replyStyleTooltip');
  const actionCheckboxes = document.querySelectorAll('.checkbox-group input[id^="action"]');

  // Status elements
  const statusActiveThreads = document.getElementById('statusActiveThreads');
  const statusEngagedPosts  = document.getElementById('statusEngagedPosts');
  const statusRepliesSent   = document.getElementById('statusRepliesSent');
  const statusAvgWordCount  = document.getElementById('statusAvgWordCount');
  const statusCurrentStyle  = document.getElementById('statusCurrentStyle');
  const statusLastReply     = document.getElementById('statusLastReply');

  // Rate-control fields
  const statusPostsWindow = document.getElementById('statusPostsWindow');
  const statusWindowTime  = document.getElementById('statusWindowTime');
  const statusNextBreak   = document.getElementById('statusNextBreak');
  const statusLastAction  = document.getElementById('statusLastAction');

  // State
  let automationRunning = false; // UI-side
  let engagedCount = 0;
  let repliesSentTracker = 0;
  let avgWordCountTracker = 0;
  let latestRateData = null;
  let liveCountdownInterval = null;

  // Utility: show message (persistent=false auto-hides after 3s)
  function showMessage(text, isError = false, persistent = false) {
    messageDiv.textContent = text;
    messageDiv.classList.remove('hidden');
    messageDiv.style.backgroundColor = isError ? '#e53e3e' : '#3c4043';
    if (!persistent) {
      setTimeout(() => {
        messageDiv.classList.add('hidden');
        // only clear content if still same message (avoid race)
        if (messageDiv.textContent === text) messageDiv.textContent = '';
      }, 3000);
    }
  }

  // Toggle UI panels. completed=true => keep last values and show persistent completion message
  function togglePanels(running, completed = false) {
    automationRunning = running;

    if (running) {
      // show status panel, hide settings
      settingsPanel.classList.add('hidden');
      statusPanel.classList.remove('hidden');

      // stop button visible (status panel contains the stop button already)
      stopButton.style.display = 'inline-flex';
      stopButton.disabled = false;
      stopButton.textContent = '⏹ Stop Automation';
      startButton.disabled = true;

      // hide any persistent message
      messageDiv.classList.add('hidden');
      messageDiv.textContent = '';

      startLiveCountdown();
      updateStatusDisplay();
    } else {
      // show settings, hide status
      statusPanel.classList.add('hidden');
      settingsPanel.classList.remove('hidden');

      // hide/disable stop button
      stopButton.style.display = 'none';
      stopButton.disabled = true;

      // re-enable start button
      startButton.disabled = false;
      if (completed) {
        startButton.textContent = '🔄 Restart Automation';
        // keep stats visible in popup via status fields, and show persistent message below panels
        messageDiv.textContent = '✅ Automation completed.';
        messageDiv.classList.remove('hidden');
        messageDiv.style.backgroundColor = '#3c4043';
      } else {
        startButton.textContent = '▶ Start Automation';
        engagedCount = 0;
        repliesSentTracker = 0;
        avgWordCountTracker = 0;
        latestRateData = null;
        messageDiv.classList.add('hidden');
        messageDiv.textContent = '';
      }

      stopLiveCountdown();
      updateStatusDisplay();
    }
  }

  // Update the status & rate-control UI (rateData optional)
  function updateStatusDisplay(rateData = null) {
    statusEngagedPosts.textContent = engagedCount;
    statusRepliesSent.textContent = repliesSentTracker;
    statusAvgWordCount.textContent = repliesSentTracker > 0 ? avgWordCountTracker.toFixed(1) : 'N/A';
    statusActiveThreads.textContent = automationRunning ? '1' : '0';
    statusCurrentStyle.textContent = customPromptInput.value.trim() ? 'Custom' : replyStyleSelect.value;
    statusLastReply.textContent = 'Updating...';

    if (rateData) {
      latestRateData = rateData;
      statusPostsWindow.textContent = `${rateData.postsThisWindow}/${rateData.maxPostsPerWindow ?? 0}`;
      if (rateData.windowResetTimeMs) {
        statusWindowTime.textContent = `${Math.max(0, Math.ceil((rateData.windowResetTimeMs - Date.now())/1000))}s`;
      } else {
        statusWindowTime.textContent = 'N/A';
      }
      if (typeof rateData.nextBreakInPosts === 'number') {
        statusNextBreak.textContent = `${rateData.nextBreakInPosts} post(s)`;
      } else if (rateData.scheduledBreakUntilMs) {
        statusNextBreak.textContent = `Break active (${Math.max(0, Math.ceil((rateData.scheduledBreakUntilMs - Date.now())/1000))}s left)`;
      } else {
        statusNextBreak.textContent = 'N/A';
      }
      if (typeof rateData.lastActionDurationMs === 'number') {
        statusLastAction.textContent = `${(rateData.lastActionDurationMs/1000).toFixed(1)}s`;
      } else {
        statusLastAction.textContent = 'N/A';
      }
    } else if (latestRateData) {
      // refresh using stored latestRateData
      updateStatusDisplay(latestRateData);
    } else {
      statusPostsWindow.textContent = '0/0';
      statusWindowTime.textContent = 'N/A';
      statusNextBreak.textContent = 'N/A';
      statusLastAction.textContent = 'N/A';
    }
  }

  // Live countdown updater (updates countdowns every second)
  function startLiveCountdown() {
    if (liveCountdownInterval) return;
    liveCountdownInterval = setInterval(() => {
      if (!latestRateData) return;
      if (latestRateData.windowResetTimeMs) {
        statusWindowTime.textContent = `${Math.max(0, Math.ceil((latestRateData.windowResetTimeMs - Date.now())/1000))}s`;
      }
      if (latestRateData.scheduledBreakUntilMs) {
        statusNextBreak.textContent = `Break active (${Math.max(0, Math.ceil((latestRateData.scheduledBreakUntilMs - Date.now())/1000))}s left)`;
      } else if (typeof latestRateData.nextBreakInPosts === 'number') {
        statusNextBreak.textContent = `${latestRateData.nextBreakInPosts} post(s)`;
      }
    }, 1000);
  }
  function stopLiveCountdown() {
    if (liveCountdownInterval) {
      clearInterval(liveCountdownInterval);
      liveCountdownInterval = null;
    }
  }

  // Save/load settings (unchanged)
  function saveSettings() {
    const settings = {
      numPosts: numPostsInput.value,
      pageSkip: pageSkipInput.value,
      wordCount: wordCountSlider.value,
      customPrompt: customPromptInput.value,
      selectedReplyStyle: replyStyleSelect.value,
      selectedActions: Array.from(actionCheckboxes).filter(cb => cb.checked).map(cb => cb.id.replace('action','').toLowerCase())
    };
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ automationSettings: settings }, () => {
        console.log('Settings saved:', settings);
        showMessage('Settings saved successfully!');
      });
    } else {
      localStorage.setItem('automationSettings', JSON.stringify(settings));
      console.log('MOCK: Settings saved to localStorage:', settings);
      showMessage('Settings saved successfully! (Preview Mode)');
    }
  }

  function loadSettings() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get('automationSettings', (data) => {
        const settings = data.automationSettings;
        if (settings) {
          numPostsInput.value = settings.numPosts || 1;
          pageSkipInput.value = settings.pageSkip || 0;
          wordCountSlider.value = settings.wordCount || 10;
          customPromptInput.value = settings.customPrompt || '';
          replyStyleSelect.value = settings.selectedReplyStyle || 'casual';
          actionCheckboxes.forEach(cb => {
            const actionName = cb.id.replace('action','').toLowerCase();
            cb.checked = settings.selectedActions ? settings.selectedActions.includes(actionName) : false;
          });
        } else {
          replyStyleSelect.value = 'casual';
          document.getElementById('actionLike').checked = true;
        }
        updateWordCountDisplay();
        updateReplyStyleAndCustomPromptState();
      });
    } else {
      try {
        const settings = JSON.parse(localStorage.getItem('automationSettings'));
        if (settings) {
          numPostsInput.value = settings.numPosts || 1;
          pageSkipInput.value = settings.pageSkip || 0;
          wordCountSlider.value = settings.wordCount || 10;
          customPromptInput.value = settings.customPrompt || '';
          replyStyleSelect.value = settings.selectedReplyStyle || 'casual';
          actionCheckboxes.forEach(cb => {
            const actionName = cb.id.replace('action','').toLowerCase();
            cb.checked = settings.selectedActions ? settings.selectedActions.includes(actionName) : false;
          });
        } else {
          replyStyleSelect.value = 'casual';
          document.getElementById('actionLike').checked = true;
        }
        updateWordCountDisplay();
        updateReplyStyleAndCustomPromptState();
      } catch (e) {
        console.error('Error loading settings:', e);
        replyStyleSelect.value = 'casual';
        document.getElementById('actionLike').checked = true;
        updateWordCountDisplay();
        updateReplyStyleAndCustomPromptState();
      }
    }
  }

  // small UI helpers
  function updateWordCountDisplay() {
    wordCountValueSpan.textContent = wordCountSlider.value === wordCountSlider.max ? '∞' : wordCountSlider.value;
  }
  function updateReplyStyleAndCustomPromptState() {
    const customActive = customPromptInput.value.trim().length > 0;
    replyStyleSelect.disabled = customActive;
    if (customActive) replyStyleTooltip.classList.add('active'); else replyStyleTooltip.classList.remove('active');
  }

  /* -------------------------
     Events
     ------------------------- */

  saveSettingsButton.addEventListener('click', saveSettings);
  wordCountSlider.addEventListener('input', updateWordCountDisplay);
  customPromptInput.addEventListener('input', updateReplyStyleAndCustomPromptState);
  replyStyleSelect.addEventListener('change', updateReplyStyleAndCustomPromptState);

  // Close button — actually closes the popup window
  closeButtonStatus.addEventListener('click', () => {
    try { window.close(); } catch (e) {
      // fallback hide
      settingsPanel.classList.add('hidden');
      statusPanel.classList.add('hidden');
    }
  });

  // Start button — only toggle to status view if content script responds with success (or in mock mode)
  startButton.addEventListener('click', () => {
    // clear persistent completion message if present
    messageDiv.classList.add('hidden');
    messageDiv.textContent = '';

    const numPosts = parseInt(numPostsInput.value, 10);
    const pageSkip = parseInt(pageSkipInput.value, 10);
    const wordCount = wordCountSlider.value === wordCountSlider.max ? 'unlimited' : parseInt(wordCountSlider.value, 10);
    const customPrompt = customPromptInput.value.trim();
    const selectedReplyStyle = replyStyleSelect.value;

    // validations
    if (isNaN(numPosts) || numPosts <= 0) return showMessage('Please enter a valid number of posts (greater than 0).', true);
    if (isNaN(pageSkip) || pageSkip < 0) return showMessage('Page Skip must be >= 0', true);

    const selectedActions = Array.from(actionCheckboxes).filter(cb => cb.checked).map(cb => cb.id.replace('action','').toLowerCase());
    if (selectedActions.length === 0) return showMessage('Please select at least one engagement action.', true);
    if ((selectedActions.includes('reply') || selectedActions.includes('quote')) && !customPrompt && !selectedReplyStyle) {
      return showMessage('Please select a Reply Style or enter a Custom Prompt for replies/quotes.', true);
    }

    // real extension environment
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.scripting) {
      chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
        if (!tabs.length) return showMessage('No active tab found. Please open a social media page.', true);
        const tabId = tabs[0].id;
        try {
          await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
          chrome.tabs.sendMessage(tabId, {
            action: 'startAutomation',
            numPosts, pageSkip, selectedActions, wordCount,
            replyStyle: customPrompt ? 'custom' : selectedReplyStyle, customPrompt
          }, (response) => {
            if (chrome.runtime.lastError) {
              return showMessage('Error starting automation: ' + chrome.runtime.lastError.message, true);
            }
            if (response && response.status === 'success') {
              togglePanels(true);
              showMessage('Automation started!', false);
            } else {
              showMessage('Failed to start automation: ' + (response?.message || 'no response'), true);
            }
          });
        } catch (err) {
          showMessage('Failed to inject content script: ' + err.message, true);
        }
      });
    } else {
      // mock preview mode: directly toggle panels and simulate updates
      showMessage('Automation started! (Preview Mode)', false);
      togglePanels(true);
      // simulate a short mock run then finish with persistent message
      setTimeout(() => {
        engagedCount = Math.max(1, engagedCount);
        repliesSentTracker = repliesSentTracker;
        avgWordCountTracker = avgWordCountTracker;
        updateStatusDisplay({
          postsThisWindow: 1,
          maxPostsPerWindow: 2,
          windowResetTimeMs: Date.now() + 60000,
          nextBreakInPosts: 3,
          scheduledBreakUntilMs: null,
          lastActionDurationMs: 1200
        });
      }, 800);
    }
  });

  // Stop/Restart logic
  stopButton.addEventListener('click', () => {
    if (automationRunning) {
      // send stop message when available
      if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.sendMessage) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (!tabs.length) {
            togglePanels(false, true);
            return;
          }
          chrome.tabs.sendMessage(tabs[0].id, { action: 'stopAutomation' }, (response) => {
            if (chrome.runtime.lastError) {
              showMessage('Error stopping automation: ' + chrome.runtime.lastError.message, true);
              return;
            }
            // either way show completed state
            togglePanels(false, true);
            showMessage('Automation stopped.', false, true);
          });
        });
      } else {
        // preview
        togglePanels(false, true);
        showMessage('Automation stopped (Preview Mode).', false, true);
      }
    } else {
      // treat as 'restart' -> start again
      messageDiv.classList.add('hidden');
      messageDiv.textContent = '';
      startButton.click();
    }
  });

  // Listen for status updates from content script
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((request) => {
      if (request.type === 'updateStatus') {
        engagedCount = request.engagedPosts ?? engagedCount;
        repliesSentTracker = request.repliesSent ?? repliesSentTracker;
        avgWordCountTracker = request.avgWordCount ?? avgWordCountTracker;
        updateStatusDisplay(request.rateData ?? null);
      } else if (request.type === 'automationComplete') {
        showMessage(request.message ?? 'Automation complete', request.status === 'error', true);
        togglePanels(false, true);
      }
    });
  }

  // bootstrap
  loadSettings();
  updateWordCountDisplay();
  updateReplyStyleAndCustomPromptState();
  // ensure status hidden at load
  togglePanels(false, false);
});
