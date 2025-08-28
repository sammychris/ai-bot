// background.js
// This script runs in the background of the Chrome extension and handles AI API calls,
// coordinates DOM scraping for Grok analysis, and manages API key storage.

// --- API Key Management (On Install) ---
// This listener runs when the extension is first installed or updated.
chrome.runtime.onInstalled.addListener(() => {
    // Check if an API key is already stored.
    // If not, open the options page to prompt the user to enter it.
    chrome.storage.sync.get(["geminiApiKey"], (result) => {
      if (!result.geminiApiKey) {
        console.log("No Gemini API key found. Opening options page for setup.");
        chrome.tabs.create({
          url: "options.html",
        }).catch(err => console.error("Error opening options page:", err));
      } else {
        console.log("Gemini API key found on install:", result.geminiApiKey.substring(0, 5) + "..."); // Log masked key
      }
    });
  });
  
  
  // --- AI Text Cleaning and Prompt Generation Functions ---
  // These functions clean raw social media text and format it into prompts for the AI.
  // They are kept in the background script to centralize AI logic.
  
  /**
   * Cleans and structures raw text scraped from a social media post,
   * differentiating between a single post and a reply quoting another post.
   * This function is robust to common Twitter/X DOM artifacts.
   *
   * @param {string} rawText The raw, uncleaned text from a social media scrape.
   * @returns {object} An object containing:
   * - originalTweet: The cleaned content of the quoted post (null if no quote).
   * - replyTweet: The cleaned content of the main reply/single post.
   */
  function cleanAndStructureTweet(rawText) {
    // --- Step 1: Initial cleanup of common irrelevant patterns ---
    // Remove "You reposted" and associated username/timestamp directly at the start.
    let cleanedText = rawText.replace(/You reposted\n\s*@?\w+\n\s*@\w+\s*·\s*\d+[mhdw]\s*/, '').trim();

    // Remove standalone timestamps and usernames that might appear at the very beginning
    cleanedText = cleanedText.replace(/^@\w+\s*·\s*\d+[mhdw]\s*/, '').trim();

    // --- Step 2: Attempt to identify and separate quoted content ---
    const quotePattern = /(?:\n\s*Quote\s*@\w+\s*·\s*\d+[mhdw]\s*)/;
    const parts = cleanedText.split(quotePattern);

    let originalTweet = '';
    let replyTweet = '';

    if (parts.length > 1) {
        // Quoted tweet scenario
        replyTweet = parts[0].trim();
        originalTweet = parts[1].trim();

        // Clean originalTweet
        originalTweet = originalTweet.replace(/@\w+\s*·\s*\d+[mhdw]\s*/g, '').trim();
        originalTweet = originalTweet.replace(/\d+\s+\d+\s+\d+$/, '').trim();
    } else {
        // No quote pattern found
        replyTweet = cleanedText;
    }

    // --- Step 3: Final common cleaning for all parts ---
    if (replyTweet) {
        replyTweet = replyTweet.replace(/\n+/g, ' ').trim();
        if (replyTweet.startsWith("'") && replyTweet.endsWith("'")) {
            replyTweet = replyTweet.substring(1, replyTweet.length - 1);
        }
        replyTweet = replyTweet.replace(/\s+\d+\s*\d*\s*\d*$/, '').trim();
    }

    if (originalTweet) {
        originalTweet = originalTweet.replace(/\n+/g, ' ').trim();
        if (originalTweet.startsWith("'") && originalTweet.endsWith("'")) {
            originalTweet = originalTweet.substring(1, originalTweet.length - 1);
        }
        originalTweet = originalTweet.replace(/\s+\d+\s*\d*\s*\d*$/, '').trim();
    }

    return {
        originalTweet: originalTweet,
        replyTweet: replyTweet
    };
}

  
  /**
   * Generates the AI prompt string based on cleaned tweet data and automation settings.
   *
   * @param {object} cleanedData An object returned by cleanAndStructureTweet.
   * @param {string} cleanedData.originalTweet The cleaned content of the quoted tweet (null if no quote).
   * @param {string} cleanedData.replyTweet The cleaned content of the main reply/single tweet.
   * @param {number} wordCount The desired word count for the AI's response.
   * @param {string} replyStyle The desired style for the AI's response (e.g., 'casual', 'funny').
   * @param {string} customPrompt An optional custom prompt string to prepend to the AI instructions.
   * @returns {string} The formatted prompt string ready for the AI.
   */
  function generateTweetReplyPrompt(cleanedData, wordCount, replyStyle, customPrompt) {
      let instructions = `You are a Twitter bot. Your task is to generate a short, ${wordCount}-word reply. The reply should be in a ${replyStyle || 'casual'}, conversational tone. Do not use hashtags or emojis.`;
  
      if (customPrompt) {
          instructions = `${customPrompt}\n\n${instructions}`;
      }
  
      if (cleanedData.originalTweet) {
    let geminiTestPrompt =  `${instructions.replace('reply', 'reply to the following conversation')}
  
  Context of the conversation:
  
  Original tweet: ${cleanedData.originalTweet}
  
  Reply: ${cleanedData.replyTweet}
  
  My ${wordCount}-word reply:`;
      } else {
         `${instructions.replace('conversation', 'tweet')}
  
            Context:
            ${cleanedData.replyTweet}
            
            My ${wordCount}-word reply:`;
      }

      let chatGptTestPrompt = `You're a real person casually replying to posts on X (formerly Twitter). Your job is to respond in a way that feels natural, relatable, and native to the timeline.

**Rules:**
- Keep replies between 3 to 10 words, no more
- Match the mood and tone of the original post
- Use casual, everyday language (slang and emojis okay)
- Be reactive — respond like a user scrolling and replying fast
- No full sentences unless natural
- Don’t overthink — go for vibe and relatability
- Do NOT explain or summarize

**Examples:**

_Post:_ "This baby just told me to chill 😭"  
_Reply:_ "nahh babies too advanced now 😭"

_Post:_ "Why is rent due every month 😭"  
_Reply:_ "like give us a break fr"

_Post:_ "I cooked jollof in the air fryer"  
_Reply:_ "be serious 😭 how’d it taste?"

_Post:_ "Woke up anxious for no reason"  
_Reply:_ "me literally every single day"

Now reply in 3 to 10 words to this tweet:

**Tweet:**  
${cleanedData.replyTweet}
`;
      return chatGptTestPrompt;

  }
  
  /**
   * Generates an AI prompt string for summarizing a social media post.
   *
   * @param {string} text The text of the post to summarize.
   * @returns {string} The formatted prompt string for summarization.
   */
  function generateSummaryPrompt(text) {
      // Example from user's provided code for summarizing
      // Note: The original provided `getGeminiSummary` had a `summaryType` parameter,
      // which is not directly used here but could be integrated if different summary lengths/styles are needed.
      const maxLength = 30000; // Example max length for text before truncation for API
      const truncatedText = text.length > maxLength ? text.substring(0, maxLength) + "..." : text;
  
      // This prompt structure directly mirrors the "brief" case from the user's provided getGeminiSummary
      return `Provide a brief summary of the following social media post in 2-3 sentences:\n\n${truncatedText}`;
  }
  
  
  // --- Grok Text Scraping Function (To be injected and executed in content script's context) ---
  
  /**
   * Extracts the analytical text content from the Grok UI (modal or drawer).
   * This function is designed to run within the context of the active webpage's DOM.
   * It will be executed via chrome.scripting.executeScript from the background.js.
   * @returns {string} The extracted Grok text, or an empty string if not found.
   */
  function scrapeGrokTextFromDom() {
      let textContent = "";
  
      const grokModal = document.querySelector('div[aria-label="Grok"][role="dialog"]') ||
                        document.querySelector('div[aria-labelledby*="Grok"]');
  
      if (grokModal) {
          const textElement = grokModal.querySelector('div[dir="ltr"] ul[dir="ltr"]');
          if (textElement) {
              textContent = textElement.innerText.trim();
              console.log("Content script (via background) found text in Grok modal:", textContent.substring(0, Math.min(textContent.length, 100)) + "...");
          } else {
              console.warn("⚠️ Content script (via background): Could not find Grok analysis result text element in the modal.");
          }
          return textContent;
      }
  
      const grokDrawer = document.querySelector('div[data-testid="GrokDrawer"]');
      if (grokDrawer) {
          const textElement = grokDrawer.querySelector('div[dir="ltr"] ul[dir="ltr"]');
          if (textElement) {
              textContent = textElement.innerText.trim();
              console.log("Content script (via background) found text in GrokDrawer:", textContent.substring(0, Math.min(textContent.length, 100)) + "...");
          } else {
              console.warn("⚠️ Content script (via background): Text content not found in GrokDrawer.");
          }
          return textContent;
      }
  
      console.warn("⚠️ Content script (via background): Neither Grok modal nor GrokDrawer found. Grok content could not be extracted.");
      return "";
  }
  
  
  // --- Main Message Listener ---
  
  // Listens for messages from other parts of the extension (e.g., content script, popup)
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      console.log("Background script received message:", request);
  
      // Handle all AI generation requests
          const rawTextToAnalyze = request.text;
          const wordCount = request.wordCount;
          const replyStyle = request.replyStyle;
          const customPrompt = request.customPrompt;
          const requestType = "generateReply";
  
          console.log(`Background script preparing to generate ${requestType} for:`, rawTextToAnalyze.substring(0, Math.min(rawTextToAnalyze.length, 100)) + "...");
  
          // Retrieve API key from storage before making the API call
          chrome.storage.sync.get(["geminiApiKey"], async (result) => {
              const apiKey = result.geminiApiKey;
              console.log({apiKey})
  
              if (!apiKey) {
                  console.error("Gemini API key not found in storage. Cannot generate AI response.");
                  sendResponse({
                      status: "error",
                      message: "Gemini API key not found. Please set your API key in the extension options."
                  });
                  return; // Stop execution if key is missing
              }
  
              
              let cleanedData = cleanAndStructureTweet(rawTextToAnalyze);
              let prompt = generateTweetReplyPrompt(cleanedData, wordCount, replyStyle, customPrompt);
             
  
              // Gemini API configuration
              // Ensure this URL matches the model you have access to.
              // Using gemini-2.0-flash as per your curl command example.
              const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`;
  
              const payload = {
                  contents: [{ role: "user", parts: [{ text: prompt }] }]
              };
  
              console.log("DEBUG: Final PROMPT sent to Gemini:", prompt);
              console.log("DEBUG: API URL:", apiUrl);
              console.log("DEBUG: API Payload:", JSON.stringify(payload, null, 2));
  
              // Function to make the API call with exponential backoff
              async function callGeminiApi(retries = 3, delay = 1000) {
                  try {
                      console.log("DEBUG: Initiating fetch to Gemini API...");
                      const response = await fetch(apiUrl, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify(payload)
                      });
                      console.log("DEBUG: Fetch response received. Status:", response.status, response.statusText);
  
                      if (!response.ok) {
                          if (response.status === 429 && retries > 0) {
                              console.warn(`API rate limit hit (${requestType}). Retrying in ${delay / 1000}s... (Retries left: ${retries})`);
                              await new Promise(res => setTimeout(res, delay));
                              return callGeminiApi(retries - 1, delay * 2);
                          }
                          const errorData = await response.json().catch(() => ({})); // Try parsing as JSON, fallback to empty object
                          const errorMessage = errorData.error?.message || `API error: ${response.status} ${response.statusText}`;
                          console.error(`DEBUG: API error details: ${JSON.stringify(errorData, null, 2)}`);
                          throw new Error(errorMessage);
                      }
  
                      const result = await response.json();
                      console.log("DEBUG: Full API result (JSON):", JSON.stringify(result, null, 2));
  
                      if (result.candidates && result.candidates.length > 0 &&
                          result.candidates[0].content && result.candidates[0].content.parts &&
                          result.candidates[0].content.parts.length > 0) {
                          let aiText = result.candidates[0].content.parts[0].text.trim();
  
                          if ((requestType === "generateReply" || requestType === "generateQuote") && wordCount !== 'unlimited' && aiText.split(/\s+/).length > wordCount) {
                            console.log({aiText})  
                            aiText = aiText.split(/\s+/).slice(0, wordCount).join(' ');
                             
                              if (wordCount > 0) {
                                  aiText += '...';
                              }
                          }
  
                          console.log(`DEBUG: AI Generated (${requestType}):`, aiText);
                          sendResponse({ status: "success", text: aiText });
                      } else {
                          console.error(`DEBUG: Unexpected API response structure or empty content for ${requestType}:`, JSON.stringify(result, null, 2));
                          sendResponse({ status: "error", message: `Failed to get a valid ${requestType} from AI.` });
                      }
                  } catch (error) {
                      console.error(`DEBUG: Error in callGeminiApi for ${requestType}:`, error);
                      sendResponse({ status: "error", message: `Error generating ${requestType}: ${error.message}` });
                  }
              }
  
              callGeminiApi();
          });
        return true; // Indicate that sendResponse will be called asynchronously 
  });
  