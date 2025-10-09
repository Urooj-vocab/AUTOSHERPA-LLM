require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const axios = require('axios');
// Import database connection
const pool = require('./db');
const { routeMessage } = require('./utils/mainRouter');
const responseGenerator = require('./utils/responseGenerator');
const MessageLogger = require('./utils/messageLogger');
const { classifyMessage } = require('./utils/ruleEngine');
const { callGemini } = require('./utils/llmHandler');
const slotStore = require('./utils/slotStore');
const { getMissingSlots, getPromptFor, buildConfirmation } = require('./utils/slotRequirements');
const sessions = {}; 

const app = express();
app.use(bodyParser.json());

app.use('/images', express.static('images'));
app.use('/uploads', express.static('uploads'));
const WHATSAPP_TOKEN = process.env.WHATSAPP_API_TOKEN;
const WHATSAPP_PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;
const API_BASE_URL = `https://graph.facebook.com/v17.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`;

// Validate environment variables
if (!WHATSAPP_TOKEN) {
  console.error("❌ WHATSAPP_API_TOKEN is not set in environment variables");
  process.exit(1);
}

if (!WHATSAPP_PHONE_NUMBER_ID) {
  console.error("❌ WHATSAPP_PHONE_NUMBER_ID is not set in environment variables");
  process.exit(1);
}

console.log("🔧 WhatsApp Configuration:");
console.log("📱 Phone Number ID:", WHATSAPP_PHONE_NUMBER_ID);
console.log("🔑 Token available:", WHATSAPP_TOKEN ? "Yes" : "No");
console.log("🌐 API Base URL:", API_BASE_URL);

// WhatsApp Bot Server
const WHATSAPP_PORT = process.env.WHATSAPP_PORT || 3001;

// Health check endpoint
app.get('/health', async (req, res) => {
  try {
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    res.json({ status: 'healthy', database: 'connected' });
  } catch (error) {
    console.error('Health check failed:', error);
    res.status(500).json({ status: 'unhealthy', database: 'disconnected', error: error.message });
  }
});

// Webhook Verification
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  const VERIFY_TOKEN = process.env.VERIFY_TOKEN || 'auto';

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('✅ Webhook verified');
    res.status(200).send(challenge);
  } else {
    console.log('❌ Webhook verification failed');
    console.log('Expected token:', VERIFY_TOKEN);
    console.log('Received token:', token);
    res.sendStatus(403);
  }
});

app.post('/webhook', async (req, res) => {
  try {
    const entry = req.body?.entry?.[0]?.changes?.[0]?.value;
    const msg = entry?.messages?.[0];
    const from = msg?.from;

    // Support for text and interactive replies. Prefer readable titles for UI buttons/lists,
    // but use structured IDs for car selections (book_*).
    let userMsg =
      msg?.text?.body ||
      msg?.interactive?.list_reply?.title ||
      msg?.interactive?.button_reply?.title;
    const replyId = msg?.interactive?.list_reply?.id || msg?.interactive?.button_reply?.id;
    if (replyId) {
      // Keep the human-readable title for generic options (e.g., "Browse More Cars")
      // and only switch to ID for explicit car selections (book_*).
      if (typeof replyId === 'string' && replyId.startsWith('book_')) {
        userMsg = replyId;
      }
      // Store the raw reply id on the session later if needed for debugging
    }

    if (from && userMsg) {
  // Use slotStore instead of plain object
  const session = slotStore.get(from);
  // store phone on session so downstream routers can reference it
  session._phone = from;
  sessions[from] = session; // keep compatibility for mainRouter

      console.log('\n📩 Incoming Message');
      console.log('From:', from);
      console.log('Message:', userMsg);
      console.log('Session Before:', JSON.stringify(sessions[from], null, 2));
      
      // Additional validation
      if (!userMsg.trim()) {
        console.error("❌ Empty user message received");
        return res.sendStatus(200);
      }

        // --- Rule Engine (read-only classification) ---
        try {
          // Skip classification if already in a guided flow to prevent switching flows
          const step = sessions[from].step || '';
          const isBrowseFlow = step.startsWith('browse') || step === 'show_more_cars' || step === 'car_selected_options';
          const valuationFieldSteps = ['brand','model','year','fuel','kms','owner','condition','name','phone','location','other_brand_input','other_model_input','confirmation','final_options'];
          const isValuationFlow = step.startsWith('valuation') || valuationFieldSteps.includes(step);
          const isTestDriveFlow = step.startsWith('test_drive') || step.startsWith('td_');
          const isContactFlow = step.startsWith('contact') || ['contact_menu', 'callback_time', 'callback_name', 'contact_callback_phone', 'callback_reason'].includes(step);
          const isAboutFlow = step.startsWith('about') || ['about_menu', 'about_selection'].includes(step);

          let finalCls = { intent: null, confidence: 0, entities: {} };

          if (isBrowseFlow || isValuationFlow || isTestDriveFlow || isContactFlow || isAboutFlow) {
            console.log('🔒 Already in guided flow, skipping intent classification to prevent loops');
            // Don't call classifyMessage at all when in a guided flow
          } else {
            const cls = await classifyMessage(userMsg, sessions[from]);
            finalCls = cls;
            // update slots from rule engine first
            slotStore.updateSlots(from, cls.entities || {});

            // allow LLM fallback if rule engine is low-confidence
            if (!cls.intent || (cls.confidence && cls.confidence < 0.6)) {
              console.log('🤖 Low confidence. Considering Gemini fallback.');
              const llmCls = await callGemini(userMsg);
              if (llmCls && llmCls.intent) {
                // write LLM-extracted slots and use its intent
                slotStore.updateSlots(from, llmCls.entities || {});
                finalCls = llmCls;
                console.log('🔎 Gemini provided fallback classification:', finalCls);
              }
            }
          }

        // keep last intent/confidence for debugging & future logic on the session object
        sessions[from].lastIntent = finalCls.intent;
        sessions[from].lastConfidence = finalCls.confidence;

        console.log('🔎 Classification:', {
          intent: finalCls.intent,
          confidence: finalCls.confidence,
          entities: finalCls.entities
        });
        // Debug current slots
        console.log('🗂 Current slots for', from, ':', sessions[from].slots);

        const currentStep = sessions[from].step || '';
        const valuationFieldSteps2 = ['brand','model','year','fuel','kms','owner','condition','name','phone','location','other_brand_input','other_model_input','confirmation','final_options'];
        const skipSlotFilling = currentStep && (
          currentStep.startsWith('browse') || 
          currentStep === 'show_more_cars' || 
          currentStep === 'car_selected_options' ||
          currentStep.startsWith('test_drive') ||
          currentStep.startsWith('td_') ||
          currentStep === 'booking_complete' ||
          currentStep.startsWith('valuation') ||
          valuationFieldSteps2.includes(currentStep)
        );
        
        if (!skipSlotFilling) {
          try {
            const currentSlots = sessions[from].slots || {};
            let intent = sessions[from].lastIntent;

            // Minimal fallback: infer intent from extracted entities if classifier was unsure
            if (!intent) {
              const e = currentSlots || {};
              // Check for valuation-specific entities first (more specific)
              if (e.year || e.kms || e.fuel || e.owner || e.condition) {
                intent = 'valuation';
                sessions[from].lastIntent = intent;
                console.log('🧠 Inferred intent=valuation from entities');
              } else if (e.type || e.budgetMax || e.brand) {
                intent = 'browse';
                sessions[from].lastIntent = intent;
                console.log('🧠 Inferred intent=browse from entities');
              }
            }
            if (intent) {
              // For valuation intent, route directly to valuation handler instead of slot-filling
              if (intent === 'valuation') {
                console.log('🔍 Valuation intent detected, routing to valuation handler');
                sessions[from].step = 'valuation_start';
                sessions[from].lastIntent = 'valuation';
                // Clear any existing session data
                sessions[from].carIndex = 0;
                sessions[from].filteredCars = [];
                sessions[from].selectedCar = null;
                sessions[from].budget = null;
                sessions[from].type = null;
                sessions[from].testDriveDate = null;
                sessions[from].testDriveTime = null;
                sessions[from].td_name = null;
                sessions[from].td_phone = null;
                sessions[from].td_license = null;
                sessions[from].td_location_mode = null;
                sessions[from].td_home_address = null;
                sessions[from].td_drop_location = null;
                // Continue to mainRouter below
              } else {
                const missing = getMissingSlots(intent, currentSlots);
                if (missing.length > 0) {
                  const nextSlot = missing[0];
                  const prompt = getPromptFor(intent, nextSlot) || "Could you clarify?";

                  console.log(`🤔 Missing slot for ${intent}:`, nextSlot);

                  // Ask clarification and set awaiting step
                  await sendWhatsAppMessage(from, prompt);
                  sessions[from].step = `awaiting_${nextSlot}`;
                  return res.sendStatus(200);
                }

                // No missing slots -> request confirmation if not already awaiting
                if (missing.length === 0 && !sessions[from].awaitingConfirmation) {
                  const confirmMsg = buildConfirmation(intent, currentSlots);
                  if (confirmMsg) {
                    await sendWhatsAppMessage(from, confirmMsg + " (Reply 'yes' to confirm or 'no' to change)");
                    sessions[from].awaitingConfirmation = true;
                    return res.sendStatus(200);
                  }
                }
              }
            }
          } catch (e) {
            console.error('Slot requirement handling error:', e.message);
          }
        } else {
          console.log('🔒 Skipping slot-filling logic (already in browse flow)');
        }

        // Handle confirmation replies
        try {
          if (sessions[from].awaitingConfirmation) {
            const lower = userMsg.toLowerCase();
              if (lower === 'yes' || lower.includes('correct')) {
              sessions[from].awaitingConfirmation = false;
              console.log('✅ Slots confirmed. Proceeding to flow.');
              
              // Set the appropriate step based on the intent
              if (sessions[from].lastIntent === 'browse') {
                sessions[from].step = 'browse_start';
              } else if (sessions[from].lastIntent === 'valuation') {
                sessions[from].step = 'valuation_start';
              }
              
              // proceed to routing below
              try {
                // mainRouter.routeMessage(session, message, pool) returns an intentResult when flows produce it
                const intentResult = await routeMessage(sessions[from], userMsg, pool);
                if (intentResult && intentResult.message) {
                  await sendWhatsAppMessage(from, intentResult.message, intentResult.options || [], intentResult.messages || []);
                }
                return res.sendStatus(200);
              } catch (err) {
                console.error('Error executing flow after confirmation:', err);
              }
            } else if (lower === 'no' || lower.includes('change')) {
              sessions[from].awaitingConfirmation = false;
              await sendWhatsAppMessage(from, "Okay, let’s try again. What would you like?");
              slotStore.clear(from);
              return res.sendStatus(200);
            }
          }
        } catch (e) {
          console.error('Confirmation handling error:', e.message);
        }
      } catch (e) {
        console.error('RuleEngine classify error:', e.message);
      }
      // --- end Rule Engine insert ---

      // Log incoming message
      try {
        await MessageLogger.logMessage({
          phoneNumber: from,
          messageType: 'incoming',
          messageContent: userMsg,
          responseSent: false,
          sessionId: sessions[from].sessionId || null,
          userAgent: req.headers['user-agent'],
          ipAddress: req.ip || req.connection.remoteAddress
        });
      } catch (logError) {
        console.error("❌ Error logging incoming message:", logError);
      }

      let response;
      try {
        response = await routeMessage(sessions[from], userMsg, pool);
        console.log('Session After:', JSON.stringify(sessions[from], null, 2));
        console.log('Response:', JSON.stringify(response, null, 2));
        console.log('----------------------------------');
      } catch (error) {
        console.error("❌ Error in routeMessage:", error);
        response = { message: "I apologize, but I encountered an error. Please try again." };
      }

      // Validate response before sending
      if (response === null) {
        console.log("📸 No additional message needed (button already included in previous messages)");
        // Don't send any additional message
      } else if (response && response.message) {
        await sendWhatsAppMessage(from, response.message, response.options || [], response.messages || []);
        
        // Log outgoing response
        try {
          await MessageLogger.logMessage({
            phoneNumber: from,
            messageType: 'outgoing',
            messageContent: response.message,
            responseSent: true,
            responseContent: response.message,
            sessionId: sessions[from].sessionId || null,
            userAgent: req.headers['user-agent'],
            ipAddress: req.ip || req.connection.remoteAddress
          });
        } catch (logError) {
          console.error("❌ Error logging outgoing message:", logError);
        }
        
      } else {
        console.error("❌ Invalid response from routeMessage:", response);
        await sendWhatsAppMessage(from, "I apologize, but I encountered an error. Please try again.", [], []);
      }
    }

    res.sendStatus(200);
  } catch (err) {
    console.error('❌ Error handling webhook:', err.message);
    res.sendStatus(500);
  }
});

// Send WhatsApp Message
async function sendWhatsAppMessage(to, text, options = [], messages = []) {
  try {
    // Validate environment variables
    if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) {
      console.error("❌ WhatsApp configuration missing");
      return;
    }

    // Validate phone number format
    if (!to || typeof to !== 'string') {
      console.error("❌ Invalid phone number:", to);
      return;
    }

    // Validate input parameters
    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      console.error("❌ Invalid message text:", text);
      text = "I apologize, but I encountered an error. Please try again.";
    }
    
    // Ensure text doesn't exceed WhatsApp's limit
    if (text.length > 1024) {
      console.warn("⚠️ Message text too long, truncating...");
      text = text.substring(0, 1021) + "...";
    }
    
    console.log("📨 Preparing to send message to:", to);
    console.log("📝 Message Text:", text);
    console.log("🧩 Options:", options);
    console.log("📸 Messages:", messages);

    // If we have messages array (for car images and buttons), send them first
    if (messages && messages.length > 0) {
      console.log("📸 Sending car messages...");
      
      for (let i = 0; i < messages.length; i++) {
        const msg = messages[i];
        try {
          // Validate individual message
          if (!msg || !msg.type) {
            console.error("❌ Invalid message in messages array:", msg);
            continue;
          }
          
          let payload = {
            messaging_product: 'whatsapp',
            to,
            ...msg
          };

          console.log(`📦 Message ${i + 1}/${messages.length} Payload:`, JSON.stringify(payload, null, 2));
          
          const response = await axios.post(API_BASE_URL, payload, {
            headers: {
              Authorization: `Bearer ${WHATSAPP_TOKEN}`,
              'Content-Type': 'application/json'
            }
          });
          
          console.log(`✅ Message ${i + 1}/${messages.length} sent successfully`);

          // Increase delay to ensure proper message ordering
          await new Promise(resolve => setTimeout(resolve, 1000));
          
        } catch (error) {
          console.error("❌ Failed to send message:", error.message);
          if (error.response) {
            console.error("🔻 Response Data:", JSON.stringify(error.response.data, null, 2));
          }
        }
      }
      
      // If we sent messages array, check if we need to send a follow-up message with options
      if (text.trim().length > 0 && !text.startsWith("Here are some cars for you:")) {
        console.log("📸 Car images sent, sending follow-up message with options");
        // Continue to send the text message with options
      } else {
        console.log("📸 Car images sent, no follow-up message needed");
        return;
      }
    }

    let payload;

    if (options.length > 0) {
      // Limit options to 10 for WhatsApp compatibility
      const limitedOptions = options.slice(0, 10);
      const isList = limitedOptions.length > 3;
      const action = isList
        ? {
            button: 'Choose',
            sections: [
              {
                title: 'Available Options',
                rows: limitedOptions.map((opt, i) => ({
                  id: `option_${i + 1}`,
                  title: opt
                }))
              }
            ]
          }
        : {
            buttons: limitedOptions.map((opt, i) => ({
              type: 'reply',
              reply: { id: `option_${i + 1}`, title: opt }
            }))
          };

      // Validate interactive message body
      if (!text || text.trim().length === 0) {
        console.error("❌ Attempting to send empty interactive message body");
        text = "Please select an option:";
      }
      
      payload = {
        messaging_product: 'whatsapp',
        to,
        type: 'interactive',
        interactive: {
          type: isList ? 'list' : 'button',
          body: { text },
          ...(isList ? { footer: { text: 'Tap to choose from list' } } : {}),
          action
        }
      };

      console.log("📦 Payload (Interactive):", JSON.stringify(payload, null, 2));
    } else {
      // Final validation before sending
      if (!text || text.trim().length === 0) {
        console.error("❌ Attempting to send empty text message");
        text = "I apologize, but I encountered an error. Please try again.";
      }
      
      payload = {
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: text }
      };

      console.log("📦 Payload (Text):", JSON.stringify(payload, null, 2));
    }

    console.log("📤 Sending to WhatsApp API...");
    console.log("🌐 URL:", API_BASE_URL);
    console.log("📦 Payload:", JSON.stringify(payload, null, 2));
    
    const response = await axios.post(API_BASE_URL, payload, {
      headers: {
        Authorization: `Bearer ${WHATSAPP_TOKEN}`,
        'Content-Type': 'application/json'
      }
    });

    console.log("✅ WhatsApp API response status:", response.status);
    console.log("📬 Message successfully sent!");
    return response;
  } catch (error) {
    console.error("❌ Failed to send WhatsApp message:");
    if (error.response) {
      console.error("🔻 Response Data:", JSON.stringify(error.response.data, null, 2));
    } else {
      console.error("❗ Error Message:", error.message);
    }
  }
}


const server = app.listen(WHATSAPP_PORT, () => {
  console.log(`🤖 WhatsApp Bot running on port ${WHATSAPP_PORT}`);
  console.log(`📱 Webhook endpoint: http://localhost:${WHATSAPP_PORT}/webhook`);
  console.log(`🏥 Health check: http://localhost:${WHATSAPP_PORT}/health`);
  console.log(`🚗 Inventory system can be started with: npm run start`);
  console.log(`🔄 Both services can be started with: npm run both`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('🛑 SIGTERM received, shutting down gracefully');
  server.close(() => {
    console.log('✅ Server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('🛑 SIGINT received, shutting down gracefully');
  server.close(() => {
    console.log('✅ Server closed');
    process.exit(0);
  });
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  console.error('❌ Uncaught Exception:', err);
  server.close(() => {
    console.log('✅ Server closed due to uncaught exception');
    process.exit(1);
  });
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
  server.close(() => {
    console.log('✅ Server closed due to unhandled rejection');
    process.exit(1);
  });
});
