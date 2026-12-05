// flowStateManager.js
const flowStates = new Map();

// Phase 3: state is keyed by tenant scope + phone, so the same MR number on
// two companies never shares state. Scope defaults to 'demo' (legacy).


// Define the expected flow sequence

const FLOW_SEQUENCE = {
  INITIAL: {
    expectedTrigger: '#ASCVD',
    nextState: 'SIGN_IN',
    allowedActions: ['#ASCVD']
  },
  SIGN_IN: {
    expectedFlow: 'SignIn',
    nextState: 'DOCTOR_DETAILS',
    allowedActions: ['nfm_reply_SignIn'] // ✅ Only allow SignIn completion
  },
  DOCTOR_DETAILS: {
    expectedFlow: 'DoctorDetails',
    nextState: 'WAITING_DOCTOR_CONSENT',
    allowedActions: ['nfm_reply_DoctorDetails', 'reenter_doctor', 'demo_video', 'continue_assessment'] // ✅ Only allow doctor details completion
  },
   WAITING_DOCTOR_CONSENT: {
    expectedType: 'system', // No user action expected, waiting for doctor
    nextState: 'ASSESSMENT_MENU',
    allowedActions: [] // No user actions allowed while waiting
  },
  ASSESSMENT_MENU: {
    expectedType: 'list_reply',
    nextState: 'ASSESSMENT_IN_PROGRESS',
    allowedActions: [
      'ascvd',
      'copd_assessment',
      'gerd',
      'gerd-fssg',
      'osdi',
      'bfi',
      'iron',
      // Also allow disabled ones to show "coming soon"
      'abc_cardio',
      'abc_cardio_disabled',
      'stroke_risk',
      'stroke_risk_disabled',
      'heart_failure',
      'heart_failure_disabled',
      'dementia_screen',
      'dementia_screen_disabled',
      'diabetes_risk',
      'diabetes_risk_disabled',
      'kidney_function',
      'kidney_function_disabled'
    ]
  },
  ASSESSMENT_IN_PROGRESS: {
    expectedFlow: ['ASCVD', 'COPD', 'GERD', 'FSSG','OSDI','BFI','IRON'],
    nextState: 'ASSESSMENT_COMPLETE',
    allowedActions: ['nfm_reply_ASCVD', 'nfm_reply_COPD', 'nfm_reply_GERD', 'nfm_reply_FSSG', 'nfm_reply_OSDI', 'nfm_reply_BFI', 'nfm_reply_IRON']
  },
  ASSESSMENT_COMPLETE: {
    expectedType: 'button_reply',
    nextState: 'VARIABLE', // Can go to different states
    allowedActions: [
      'next_patient_ascvd',
      'next_patient_copd',
      'next_patient_gerd',
      'next_patient_fssg',
      'next_patient_osdi',
      'next_patient_bfi',
      'next_patient_iron',
      'stop_camp',
      'select_assessment'
    ]
  },
  CAMP_STOPPED: {
    expectedType: 'button_reply',
    nextState: 'VARIABLE',
    allowedActions: ['continue_next_patient', 'new_doctor', 'logout_session']
  }
};

// Initialize or get user's flow state
const keyFor = (phoneNumber, scope) => `${scope || 'demo'}:${phoneNumber}`;

const initFlowState = (phoneNumber, state = 'INITIAL', scope = 'demo') => {
  flowStates.set(keyFor(phoneNumber, scope), {
    currentState: state,
    timestamp: Date.now(),
    assessmentType: null,
    lastValidAction: null,
    scope: scope || 'demo'
  });
  return flowStates.get(keyFor(phoneNumber, scope));
};

// Get current flow state
const getFlowState = (phoneNumber, scope = 'demo') => {
  return flowStates.get(keyFor(phoneNumber, scope)) || initFlowState(phoneNumber, 'INITIAL', scope);
};

// Update flow state
const updateFlowState = (phoneNumber, newState, assessmentType = null, scope = 'demo') => {
  const state = getFlowState(phoneNumber, scope);
  state.currentState = newState;
  state.timestamp = Date.now();
  if (assessmentType) state.assessmentType = assessmentType;
  state.lastValidAction = Date.now();
  flowStates.set(keyFor(phoneNumber, scope), state);
  console.log(`✅ Flow state updated for ${scope || 'demo'}:${phoneNumber}: ${newState}`);
};

// Validate if action is allowed in current state
const isActionAllowed = (phoneNumber, action, scope = 'demo') => {
  const userState = getFlowState(phoneNumber, scope);
  const currentFlowConfig = FLOW_SEQUENCE[userState.currentState];
  
  if (!currentFlowConfig) {
    console.warn(`⚠️ Unknown flow state: ${userState.currentState}`);
    return false;
  }

  const isAllowed = currentFlowConfig.allowedActions.includes(action);
  console.log(`🔍 Action "${action}" in state "${userState.currentState}": ${isAllowed ? '✅ ALLOWED' : '❌ BLOCKED'}`);
  
  return isAllowed;
};

// Reset flow state (for #ASCVD trigger or errors)
const resetFlowState = (phoneNumber, scope = 'demo') => {
  flowStates.delete(keyFor(phoneNumber, scope));
  console.log(`🔄 Flow state reset for ${scope || 'demo'}:${phoneNumber}`);
};

// Clean up old states (run periodically)
const cleanupOldStates = () => {
  const now = Date.now();
  const MAX_AGE = 24 * 60 * 60 * 1000; // 24 hours
  
  for (const [phone, state] of flowStates.entries()) {
    if (now - state.timestamp > MAX_AGE) {
      flowStates.delete(phone);
      console.log(`🧹 Cleaned up old flow state for ${phone}`);
    }
  }
};

// Run cleanup every hour
setInterval(cleanupOldStates, 60 * 60 * 1000);

module.exports = {
  initFlowState,
  getFlowState,
  updateFlowState,
  isActionAllowed,
  resetFlowState,
  FLOW_SEQUENCE
};
