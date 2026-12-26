export type SupportedLanguage = 'en' | 'am' | 'om' | 'sw' | 'ar' | 'fr' | 'es';

export interface LanguageMeta {
  code: SupportedLanguage;
  name: string;
  nativeName: string;
  dir: 'ltr' | 'rtl';
  note: string;
}

export const SUPPORTED_LANGUAGES: readonly LanguageMeta[] = [
  { code: 'en', name: 'English', nativeName: 'English', dir: 'ltr', note: 'Default · LTR' },
  { code: 'am', name: 'Amharic', nativeName: 'አማርኛ', dir: 'ltr', note: 'Ethiopic · LTR' },
  { code: 'om', name: 'Afan Oromo', nativeName: 'Afaan Oromoo', dir: 'ltr', note: 'Latin · LTR' },
  { code: 'sw', name: 'Swahili', nativeName: 'Kiswahili', dir: 'ltr', note: 'East Africa · LTR' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', dir: 'rtl', note: 'RTL layout' },
  { code: 'fr', name: 'French', nativeName: 'Français', dir: 'ltr', note: 'Latin · LTR' },
  { code: 'es', name: 'Spanish', nativeName: 'Español', dir: 'ltr', note: 'Latin · LTR' },
] as const;

export interface GuideItemTranslation {
  label: string;
  summary: string;
  actions: string[];
}

export interface FaqItemTranslation {
  question: string;
  answer: string[];
}

export interface TranslationSchema {
  nav: {
    billing: string;
    reports: string;
    inventoryProcurement: string;
    settingsAdmin: string;
    openPos: string;
    kitchen: string;
    guestMenu: string;
    tables: string;
    reservations: string;
    tasks: string;
    salesReports: string;
    itemsMenu: string;
    inventory: string;
    settings: string;
    staff: string;
    approvals: string;
    roles: string;
    auditTrail: string;
    subscription: string;
    checkIn: string;
    checkOut: string;
    onBreak: string;
    shiftInShort: string;
    shiftOutShort: string;
    shiftBreakShort: string;
    lightTheme: string;
    darkTheme: string;
    toggleTheme: string;
    signOut: string;
    exitGuestSignOut: string;
    exit: string;
    helpGuide: string;
    findUs: string;
    adminControls: string;
    userProfile: string;
    expandSidebar: string;
    collapseSidebar: string;
    closeMenu: string;
    mobileNavigation: string;
    workspaceNavigation: string;
  };
  common: {
    save: string;
    cancel: string;
    delete: string;
    edit: string;
    add: string;
    search: string;
    filter: string;
    close: string;
    done: string;
    gotIt: string;
    back: string;
    confirm: string;
    reset: string;
    retry: string;
    loading: string;
    noResults: string;
    active: string;
    inactive: string;
    all: string;
    status: string;
    currency: string;
    signIn: string;
    signOut: string;
    yes: string;
    no: string;
    today: string;
    yesterday: string;
    last7Days: string;
    print: string;
    share: string;
    csv: string;
    reorder: string;
    addItem: string;
    items: string;
    categories: string;
  };
  status: {
    pending: string;
    active: string;
    onBreak: string;
    preparing: string;
    ready: string;
    served: string;
    completed: string;
    cancelled: string;
    paid: string;
    unpaid: string;
    available: string;
    occupied: string;
    reserved: string;
    cleaning: string;
    maintenance: string;
    lowStock: string;
    outOfStock: string;
    inStock: string;
  };
  simulator: {
    bannerShort: string;
    bannerDetail: string;
    minimizedExpand: string;
    minimizeBanner: string;
    expandBanner: string;
    resetDemo: string;
    exitSimulator: string;
    exitSimulatorFull: string;
    tryDemoSimulator: string;
    demoSimulator: string;
    simulatorActive: string;
    practiceSubtitle: string;
    practiceData: string;
    live: string;
    sampleRestaurant: string;
    activeRolePersona: string;
    subscriptionPlanPreview: string;
    basic: string;
    pro: string;
    branchLocation: string;
    proOnly: string;
    records: string;
    users: string;
    closePanel: string;
    dismissNotice: string;
    simulatorPillPrefix: string;
  };
  pwa: {
    installApp: string;
    installTitle: string;
    iosIntro: string;
    iosStep1: string;
    iosStep2: string;
    iosStep3: string;
  };
  settings: {
    title: string;
    subtitle: string;
    company: string;
    printer: string;
    language: string;
    languageSavedNote: string;
    languageUpdatedToast: string;
    payments: string;
    paymentsSubtitle: string;
    tables: string;
    tablesSubtitle: string;
    location: string;
    locationSubtitle: string;
    roles: string;
    rolesSubtitle: string;
    customers: string;
    customersSubtitle: string;
    expenses: string;
    expensesSubtitle: string;
    backup: string;
    backupSubtitle: string;
    backupManagerOnly: string;
    backupDownloaded: string;
    help: string;
    helpSubtitle: string;
    demoSubActive: string;
    demoSubInactive: string;
    workspace: string;
    plan: string;
    signedInAs: string;
    openProfile: string;
    manageSubscription: string;
    paperWidth: string;
    thermalSuffix: string;
    logoOn: string;
    logoOff: string;
    showLogoOnReceipt: string;
    receiptFooterMessage: string;
    receiptPrefsSaved: string;
    receiptPrefsError: string;
    chapaTitle: string;
    chapaDesc: string;
    cashTitle: string;
    cashDesc: string;
    cardTitle: string;
    cardDesc: string;
    telebirrTitle: string;
    telebirrDesc: string;
    openSubscriptionBilling: string;
    selectLanguageDesc: string;
  };
  auth: {
    welcome: string;
    chooseEntry: string;
    dineInGuest: string;
    dineInGuestDesc: string;
    staffSignIn: string;
    staffSignInDesc: string;
    needStaffAccount: string;
    contactOwner: string;
    guestPersona: string;
    aliasIdentifier: string;
    aliasPlaceholder: string;
    visualIdentity: string;
    initializeSession: string;
    authConsole: string;
    continueGoogle: string;
    orUseEmail: string;
    emailLabel: string;
    passwordLabel: string;
    forgotPassword: string;
    verifyAuthority: string;
    staffProvisionedNote: string;
    resetPassword: string;
    resetSentPrefix: string;
    resetIntro: string;
    getResetLink: string;
    returnToLanding: string;
    handshakePending: string;
    handshakeDesc: string;
    authFailed: string;
    resetFailed: string;
    guestSessionError: string;
  };
  reports: {
    salesReports: string;
    weeklyOverview: string;
    noSalesData: string;
  };
  inventory: {
    searchPlaceholder: string;
    emptyState: string;
  };
  toasts: {
    saved: string;
    deleted: string;
    updated: string;
    error: string;
    permissionDenied: string;
    networkError: string;
  };
  help: {
    title: string;
    roleLabel: string;
    tabGuide: string;
    tabFaq: string;
    myRole: string;
    allRoles: string;
    filterPlaceholder: string;
    clearFilter: string;
    noMatchTitle: string;
    noMatchDesc: string;
    faqSearchPlaceholder: string;
    noFaqTitle: string;
    noFaqDesc: string;
    needMoreHelp: string;
    previewComingSoon: string;
    closeGuide: string;
    sections: {
      operations: string;
      governance: string;
      inventoryProcurement: string;
      utilitiesAccount: string;
    };
    guides: {
      guestMenu: GuideItemTranslation;
      posTerminal: GuideItemTranslation;
      kds: GuideItemTranslation;
      floorMap: GuideItemTranslation;
      reservations: GuideItemTranslation;
      catalogue: GuideItemTranslation;
      qrTools: GuideItemTranslation;
      inventory: GuideItemTranslation;
      reconciliation: GuideItemTranslation;
      procurementIntel: GuideItemTranslation;
      goodsReceiving: GuideItemTranslation;
      suppliers: GuideItemTranslation;
      purchaseOrders: GuideItemTranslation;
      accountsPayable: GuideItemTranslation;
      taskBoard: GuideItemTranslation;
      staffSettings: GuideItemTranslation;
      accountUtils: GuideItemTranslation;
    };
    faqs: {
      qrGuestBrowse: FaqItemTranslation;
      reservationToKds: FaqItemTranslation;
      roleVisibility: FaqItemTranslation;
      stockAudit: FaqItemTranslation;
      cacheRefresh: FaqItemTranslation;
      cameraQrTroubleshoot: FaqItemTranslation;
    };
  };
}
