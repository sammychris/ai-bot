// popup.js
// UI logic for the extension popup — updated to handle conditional panel toggle,
// persistent completion messages, restart behavior, and live rate-control fields.

document.addEventListener('DOMContentLoaded', () => {
    // --- UI Elements ---
    const settingsPanel = document.getElementById('settings-panel');
    const statusPanel = document.getElementById('status-panel');
    const startButton = document.getElementById('startButton');
    const stopButton = document.getElementById('stopButton');
    const saveSettingsButton = document.getElementById('saveSettingsButton');
    const closeButtonStatus = document.getElementById('closeButtonStatus');
    const messageDiv = document.getElementById('message');

    const numPostsInput = document.getElementById('numPosts');
    const pageSkipInput = document.getElementById('pageSkipInput');
    const wordCountSlider = document.getElementById('wordCountSlider');
    const wordCountValueSpan = document.getElementById('wordCountValue');
    const customPromptInput = document.getElementById('customPrompt');
    const replyStyleSelect = document.getElementById('replyStyleSelect');
    const replyStyleTooltip = document.getElementById('replyStyleTooltip');

    const actionCheckboxes = document.querySelectorAll('.checkbox-group input[id^="action"]');

    // Status Panel elements
    const statusActiveThreads = document.getElementById('statusActiveThreads');
    const statusEngagedPosts = document.getElementById('statusEngagedPosts');
    const statusRepliesSent = document.getElementById('statusRepliesSent');
    const statusAvgWordCount = document.getElementById('statusAvgWordCount');
    const statusCurrentStyle = document.getElementById('statusCurrentStyle');
    const statusLastReply = document.getElementById('statusLastReply');

    // NEW: Rate-control fields
    const statusPostsWindow = document.getElementById('statusPostsWindow');
    const statusWindowTime = document.getElementById('statusWindowTime');
    const statusNextBreak = document.getElementById('statusNextBreak');
    const statusLastAction = document.getElementById('statusLastAction');


    // Initially, settings panel visible, status panel hidden
    settingsPanel.style.display = 'block';
    statusPanel.style.display = 'none';
    
    // --- State Variables ---
    let automationRunning = false; // UI-side state
    let engagedCount = 0;
    let repliesSentTracker = 0;
    let avgWordCountTracker = 0;

    // store latest rateData (to allow live countdown)
    let latestRateData = null;
    let liveCountdownInterval = null;

    /* ------------------------------
       Helper functions
       ------------------------------ */


       console.log('test........')

    // showMessage: persistent = true => message remains until cleared manually (useful for "Automation completed")
    function showMessage(text, isError = false, persistent = false) {
        messageDiv.textContent = text;
        messageDiv.classList.remove('hidden');
        messageDiv.style.backgroundColor = isError ? '#e53e3e' : '#3c4043';
        if (!persistent) {
            setTimeout(() => {
                if (messageDiv) {
                    messageDiv.classList.add('hidden');
                    messageDiv.textContent = '';
                }
            }, 3000);
        }
    }

    // togglePanels: running = true => show status panel (automation started)
    //                running = false => show settings panel; if completed === true keep last values visible & show completion message
    function togglePanels(running, completed = false) {
        automationRunning = running;

        if (running) {
            // When automation starts: show status and hide settings
            settingsPanel.style.display = 'none';
            statusPanel.style.display = 'block';

            // Stop button must be visible & active
            stopButton.style.display = 'inline-flex';
            stopButton.disabled = false;
            stopButton.textContent = '⏹ Stop Automation';
            stopButton.classList.remove('btn-secondary');
            stopButton.classList.add('btn-primary');

            // Start button should be disabled while run is active to avoid double-starts
            startButton.disabled = true;
            startButton.textContent = '▶ Start Automation';

            // Hide any lingering transient messages
            messageDiv.classList.add('hidden');
            latestRateData = latestRateData || null;
            startLiveCountdown();
            updateStatusDisplay(); // refresh UI fields
        } else {
            // Automation stopped — show settings panel
            settingsPanel.style.display = 'block';
            statusPanel.style.display = 'none';

            // Stop button is not visible in settings view — hide it
            stopButton.style.display = 'none';
            stopButton.disabled = true;

            // Re-enable Start button and set as Restart if completed
            startButton.disabled = false;
            if (completed) {
                // keep values visible (do NOT reset engaged/replies)
                startButton.textContent = '🔄 Restart Automation';
                // show persistent completion message (do not auto-hide)
                if (messageDiv.textContent.trim() === '') {
                    messageDiv.textContent = '✅ Automation completed.';
                }
                messageDiv.classList.remove('hidden');
                messageDiv.style.backgroundColor = '#3c4043';
            } else {
                startButton.textContent = '▶ Start Automation';
                // If not completed, clear the persisted rate data & values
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

    // update rate-control & stats UI; optional rateData object updates live displays
    function updateStatusDisplay(rateData = null) {
        statusEngagedPosts.textContent = engagedCount;
        statusRepliesSent.textContent = repliesSentTracker;
        statusAvgWordCount.textContent = repliesSentTracker > 0 ? avgWordCountTracker.toFixed(1) : "N/A";
        statusActiveThreads.textContent = automationRunning ? "1" : "0";
        statusCurrentStyle.textContent = customPromptInput.value.trim() ? "Custom" : replyStyleSelect.value;
        statusLastReply.textContent = "Updating...";

        if (rateData) {
            latestRateData = rateData;
            statusPostsWindow.textContent = `${rateData.postsThisWindow}/${rateData.maxPostsPerWindow || '0'}`;

            if (rateData.windowResetTimeMs) {
                const secs = Math.max(0, Math.ceil((rateData.windowResetTimeMs - Date.now()) / 1000));
                statusWindowTime.textContent = `${secs}s`;
            } else {
                statusWindowTime.textContent = "N/A";
            }

            if (typeof rateData.nextBreakInPosts === 'number') {
                statusNextBreak.textContent = `${rateData.nextBreakInPosts} post(s)`;
            } else if (rateData.scheduledBreakUntilMs) {
                const secs = Math.max(0, Math.ceil((rateData.scheduledBreakUntilMs - Date.now()) / 1000));
                statusNextBreak.textContent = `Break active (${secs}s left)`;
            } else {
                statusNextBreak.textContent = "N/A";
            }

            if (typeof rateData.lastActionDurationMs === 'number') {
                statusLastAction.textContent = `${(rateData.lastActionDurationMs / 1000).toFixed(1)}s`;
            } else {
                statusLastAction.textContent = "N/A";
            }
        } else if (latestRateData) {
            // refresh using stored latestRateData
            updateStatusDisplay(latestRateData);
        } else {
            statusPostsWindow.textContent = "0/0";
            statusWindowTime.textContent = "N/A";
            statusNextBreak.textContent = "N/A";
            statusLastAction.textContent = "N/A";
        }
    }

    // show/hide and update live countdown on the popup
    function startLiveCountdown() {
        if (liveCountdownInterval) return;
        liveCountdownInterval = setInterval(() => {
            if (!latestRateData) return;
            if (latestRateData.windowResetTimeMs) {
                const secs = Math.max(0, Math.ceil((latestRateData.windowResetTimeMs - Date.now()) / 1000));
                statusWindowTime.textContent = `${secs}s`;
            }
            if (latestRateData.scheduledBreakUntilMs) {
                const secs = Math.max(0, Math.ceil((latestRateData.scheduledBreakUntilMs - Date.now()) / 1000));
                statusNextBreak.textContent = `Break active (${secs}s left)`;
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

    // Save/load helpers (unchanged behavior)
    function saveSettings() {
        const settings = {
            numPosts: numPostsInput.value,
            pageSkip: pageSkipInput.value,
            wordCount: wordCountSlider.value,
            customPrompt: customPromptInput.value,
            selectedReplyStyle: replyStyleSelect.value,
            selectedActions: Array.from(actionCheckboxes)
                .filter(cb => cb.checked)
                .map(cb => cb.id.replace('action', '').toLowerCase())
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
                    actionCheckboxes.forEach(checkbox => {
                        const actionName = checkbox.id.replace('action', '').toLowerCase();
                        checkbox.checked = settings.selectedActions ? settings.selectedActions.includes(actionName) : false;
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
                    actionCheckboxes.forEach(checkbox => {
                        const actionName = checkbox.id.replace('action', '').toLowerCase();
                        checkbox.checked = settings.selectedActions ? settings.selectedActions.includes(actionName) : false;
                    });
                } else {
                    replyStyleSelect.value = 'casual';
                    document.getElementById('actionLike').checked = true;
                }
                updateWordCountDisplay();
                updateReplyStyleAndCustomPromptState();
            } catch (e) {
                console.error("MOCK: Error loading settings from localStorage:", e);
                replyStyleSelect.value = 'casual';
                document.getElementById('actionLike').checked = true;
                updateWordCountDisplay();
                updateReplyStyleAndCustomPromptState();
            }
        }
    }

    // UI small helpers
    function updateWordCountDisplay() {
        const value = wordCountSlider.value;
        wordCountValueSpan.textContent = value === wordCountSlider.max ? '∞' : value;
    }
    function updateReplyStyleAndCustomPromptState() {
        const customPromptActive = customPromptInput.value.trim().length > 0;
        replyStyleSelect.disabled = customPromptActive;
        if (customPromptActive) {
            replyStyleTooltip.classList.add('active');
        } else {
            replyStyleTooltip.classList.remove('active');
        }
    }

    /* ------------------------------
       Event listeners
       ------------------------------ */

    // start
    startButton.addEventListener('click', () => {
        // clear any completed message when user explicitly restarts
        messageDiv.classList.add('hidden');
        messageDiv.textContent = '';

        const numPosts = parseInt(numPostsInput.value, 10);
        const pageSkip = parseInt(pageSkipInput.value, 10);
        const wordCount = wordCountSlider.value === wordCountSlider.max ? 'unlimited' : parseInt(wordCountSlider.value, 10);
        const customPrompt = customPromptInput.value.trim();
        const selectedReplyStyle = replyStyleSelect.value;

        if (isNaN(numPosts) || numPosts <= 0) {
            showMessage("Please enter a valid number of posts (greater than 0).", true);
            return;
        }
        if (isNaN(pageSkip) || pageSkip < 0) {
            showMessage("Page Skip must be a valid number (0 or greater).", true);
            return;
        }

        const selectedActions = Array.from(actionCheckboxes)
                                .filter(cb => cb.checked)
                                .map(cb => cb.id.replace('action', '').toLowerCase());

        if (selectedActions.length === 0) {
            showMessage("Please select at least one engagement action.", true);
            return;
        }

        if ((selectedActions.includes('reply') || selectedActions.includes('quote'))) {
            if (!customPrompt && !selectedReplyStyle) {
                showMessage("Please select a Reply Style or enter a Custom Prompt for replies/quotes.", true);
                return;
            }
        }

        // If running in a real extension environment, inject content and message it to start.
        if (typeof chrome !== 'undefined' && chrome.tabs && chrome.scripting) {
            chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
                if (tabs.length > 0) {
                    const tabId = tabs[0].id;
                    try {
                        await chrome.scripting.executeScript({
                            target: { tabId: tabId },
                            files: ['content.js']
                        });
                        console.log("content.js injected successfully.");

                        chrome.tabs.sendMessage(tabId, {
                            action: "startAutomation",
                            numPosts: numPosts,
                            pageSkip: pageSkip,
                            selectedActions: selectedActions,
                            wordCount: wordCount,
                            replyStyle: customPrompt ? 'custom' : selectedReplyStyle,
                            customPrompt: customPrompt
                        }, (response) => {
                            if (chrome.runtime.lastError) {
                                console.error("Error sending message to content script:", chrome.runtime.lastError.message);
                                showMessage("Error starting automation: " + chrome.runtime.lastError.message, true);
                                return;
                            }
                            if (response && response.status === "error" && response.message && response.message.includes("API key not found")) {
                                showMessage(response.message + " Please click 'Save Settings' and enter it.", true);
                                togglePanels(false);
                                chrome.tabs.create({ url: "options.html" }).catch(err => console.error("Error opening options page:", err));
                            } else if (response && response.status === "success") {
                                showMessage("Automation started!", false);
                                // Only switch to status panel if content script reported success
                                togglePanels(true);
                            } else if (response && response.status === "error") {
                                showMessage("Automation failed: " + response.message, true);
                                togglePanels(false);
                            } else {
                                // No explicit response — be conservative and do NOT toggle UI
                                showMessage("No response from content script. Automation not started.", true);
                            }
                        });
                    } catch (error) {
                        console.error("Error injecting content script or sending message:", error);
                        showMessage("Failed to start automation: " + error.message, true);
                    }
                } else {
                    showMessage("No active tab found. Please open a social media page.", true);
                }
            });
        } else {
            // Preview/mock mode: simulate updates including rateData so UI shows live fields
            console.log("MOCK: Simulating start automation. (Preview Mode)");
            showMessage("Automation started! (Preview Mode)", false);
            togglePanels(true);

            // mock run
            let mockEngaged = 0;
            let mockReplies = 0;
            let mockWords = 0;
            let mockPostsThisWindow = 0;
            const mockMaxPerWindow = 2;
            let mockWindowResetMs = Date.now() + 60_000;
            let mockNextBreakInPosts = 5;
            let mockLastActionMs = 0;

            const mockInterval = setInterval(() => {
                if (!automationRunning) {
                    clearInterval(mockInterval);
                    return;
                }
                if (mockEngaged < numPosts) {
                    mockEngaged++;
                    mockPostsThisWindow++;
                    mockLastActionMs = Math.floor(1000 + Math.random() * 3000);
                    if (Math.random() > 0.6) {
                        mockReplies++;
                        mockWords += Math.floor(Math.random() * 20) + 5;
                    }
                    engagedCount = mockEngaged;
                    repliesSentTracker = mockReplies;
                    avgWordCountTracker = mockReplies > 0 ? (mockWords / mockReplies) : 0;

                    latestRateData = {
                        postsThisWindow: mockPostsThisWindow,
                        maxPostsPerWindow: mockMaxPerWindow,
                        windowResetTimeMs: mockWindowResetMs,
                        nextBreakInPosts: Math.max(0, mockNextBreakInPosts - mockEngaged),
                        scheduledBreakUntilMs: null,
                        lastActionDurationMs: mockLastActionMs
                    };
                    updateStatusDisplay(latestRateData);
                } else {
                    clearInterval(mockInterval);
                    // On completion keep values and show persistent message
                    showMessage("Automation complete! (Preview Mode)", false, true);
                    togglePanels(false, true);
                }
            }, 2200);
        }
    });

    // stop / restart logic
    stopButton.addEventListener('click', () => {
        if (automationRunning) {
            // Send stop to content script if present
            if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.sendMessage) {
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    if (tabs.length > 0) {
                        chrome.tabs.sendMessage(tabs[0].id, { action: "stopAutomation" }, (response) => {
                            if (chrome.runtime.lastError) {
                                console.error("Error sending stop message:", chrome.runtime.lastError.message);
                                showMessage("Error stopping automation: " + chrome.runtime.lastError.message, true);
                                return;
                            }
                            if (response && response.status === "stopped") {
                                // Keep last values & show completion
                                showMessage("Automation stopped.", false, true);
                                togglePanels(false, true);
                                // make start button a restart control
                                startButton.textContent = '🔄 Restart Automation';
                            } else if (response && response.status === "error") {
                                showMessage("Error stopping automation: " + response.message, true);
                            } else {
                                // fallback behaviour
                                showMessage("Automation stopped (no confirmation).", false, true);
                                togglePanels(false, true);
                                startButton.textContent = '🔄 Restart Automation';
                            }
                        });
                    }
                });
            } else {
                // mock mode stop
                showMessage("Automation stopped! (Preview Mode)", false, true);
                togglePanels(false, true);
                startButton.textContent = '🔄 Restart Automation';
            }
        } else {
            // If currently not running, treat the button press as a "Restart" trigger:
            messageDiv.classList.add('hidden');
            messageDiv.textContent = '';
            startButton.click();
        }
    });

    // Close button: close popup window
    closeButtonStatus.addEventListener('click', () => {
        try { window.close(); } catch (e) { /* fallback: hide panels */
            //  settingsPanel.classList.add('hidden'); statusPanel.classList.add('hidden'); 
        }
    });

    // handle status updates from content script
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
            if (request.type === "updateStatus") {
                // update local stats and rate-data UI
                engagedCount = request.engagedPosts ?? engagedCount;
                repliesSentTracker = request.repliesSent ?? repliesSentTracker;
                avgWordCountTracker = request.avgWordCount ?? avgWordCountTracker;
                updateStatusDisplay(request.rateData || null);
            } else if (request.type === "automationComplete") {
                // On complete, keep values visible and show persistent message
                showMessage(request.message, request.status === "error", true);
                togglePanels(false, true);
                // Change start label to restart for user convenience
                startButton.textContent = '🔄 Restart Automation';
            }
        });
    }

    // small UI event bindings
    wordCountSlider.addEventListener('input', updateWordCountDisplay);
    customPromptInput.addEventListener('input', updateReplyStyleAndCustomPromptState);
    replyStyleSelect.addEventListener('change', updateReplyStyleAndCustomPromptState);

    // initial bootstrap
    loadSettings();
    updateWordCountDisplay();
    updateReplyStyleAndCustomPromptState();
    // initial UI: show settings panel
    togglePanels(false, false);
});
