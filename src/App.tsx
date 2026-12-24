import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Film,
  Home,
  LayoutGrid,
  PlusSquare,
  RefreshCw,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  clearDriveAccessToken,
  db,
  getDriveAccessToken,
  getInitialBranding,
  googleDriveProvider,
  googleSignInProvider,
  handleFirestoreError,
  OperationType,
  setDriveAccessToken,
} from './lib/firebase.ts';
import {
  deleteDriveFile,
  renameDriveFile,
  resetDriveFolderCache,
} from './lib/googleDrive.ts';
import { apiUrl, isCapacitorNativeOrigin, isStandaloneWithoutBackend } from './lib/api.ts';
import { ErrorBoundary, SocialPostLogoMark } from './components/BrandIcons.tsx';
import { WelcomeScreen } from './components/WelcomeScreen.tsx';
import { HomeView } from './components/HomeView.tsx';
import { AccountsView } from './components/AccountsView.tsx';
import { VideoLibraryView } from './components/VideoLibraryView.tsx';
import { CreatePostWizard } from './components/CreatePostWizard.tsx';
import { MyPostsView } from './components/MyPostsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { AdminPanelView } from './components/AdminPanelView.tsx';
import { SetupGuideView } from './components/SetupGuideView.tsx';
import {
  ADMIN_EMAIL,
  DEFAULT_BRANDING,
  DEFAULT_SETTINGS,
  type AppTab,
  type AvailableAccount,
  type BrandingConfig,
  type ConnectedAccount,
  type MetaConfigStatus,
  type SocialPostRecord,
  type UserSettings,
  type VideoAsset,
} from './types.ts';

const BOTTOM_NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'create', label: 'Create Post', icon: PlusSquare },
  { id: 'accounts', label: 'Accounts', icon: Users },
  { id: 'posts', label: 'My Posts', icon: LayoutGrid },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function sanitizeDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'item_1';
}

export interface SavedAccountChoice {
  email: string;
  displayName: string;
  isAdmin: boolean;
}

const RECENT_ACCOUNTS_KEY = 'socialpost_recent_accounts_v1';

function loadSavedAccounts(): SavedAccountChoice[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedAccountChoice =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as SavedAccountChoice).email === 'string' &&
          (item as SavedAccountChoice).email.includes('@'),
      )
      .slice(0, 6);
  } catch {
    return [];
  }
}

function rememberAccountChoice(signedInUser: User): SavedAccountChoice[] {
  const email = signedInUser.email?.trim();
  if (!email) return loadSavedAccounts();
  const nextItem: SavedAccountChoice = {
    email,
    displayName: signedInUser.displayName?.trim() || email.split('@')[0] || 'Account',
    isAdmin: email.toLowerCase() === ADMIN_EMAIL.toLowerCase(),
  };
  const existing = loadSavedAccounts().filter(
    (item) => item.email.toLowerCase() !== email.toLowerCase(),
  );
  const updated = [nextItem, ...existing].slice(0, 6);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_ACCOUNTS_KEY, JSON.stringify(updated));
    } catch {
      // ignore storage quota errors
    }
  }
  return updated;
}

function getFirebaseAuthCode(err: unknown): string {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code: unknown }).code)
    : '';
}

function getRuntimeHostname(): string {
  if (typeof window !== 'undefined' && window.location.hostname) {
    return window.location.hostname;
  }
  return 'localhost';
}

function formatFirebaseAuthError(err: unknown): string {
  const code = getFirebaseAuthCode(err);
  const host = getRuntimeHostname();
  const rawMsg = err instanceof Error ? err.message : '';
  if (rawMsg.includes('access_denied') || rawMsg.includes('403')) {
    return `Google blocked this Gmail (Error 403: access_denied) because the project's Google Auth Audience is still in "Testing" mode. Click "Open Google Cloud Audience" below to either Publish App or add ${ADMIN_EMAIL} to Test Users — or sign in right below with Email & Password.`;
  }
  switch (code) {
    case 'auth/unauthorized-domain':
      return `Google Sign-In is not authorized for "${host}" yet. Use Email & Password below (works directly inside the APK), or add "${host}" in Firebase Console > Authentication > Settings > Authorized domains.`;
    case 'auth/operation-not-supported-in-this-environment':
      return 'Google popup sign-in is blocked in this WebView. Please sign in with Email & Password below.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console > Authentication > Sign-in method. Please enable it and try again.';
    case 'auth/email-already-in-use':
      return 'This email is already registered (possibly via Google Sign-In). Switch to Sign In, or tap "Set / Reset Password" below to create a password for Email login.';
    case 'auth/account-exists-with-different-credential':
      return 'This email is already linked to another sign-in method. Sign in with Email & Password below, or reset your password to set one.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. If you previously signed in with Google, tap "Set / Reset Password" below to set a password for this email.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked. Please allow popups or use Email & Password sign-in below.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return 'Google sign-in popup closed or was blocked (Error 403 Testing mode if Google showed Access Blocked). You can fix it in Google Cloud Audience below or use Email & Password.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection and try again.';
    default:
      return rawMsg || 'Authentication failed. Please try again.';
  }
}

function AppInner() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountChoice[]>(() => loadSavedAccounts());
  const [showWelcome, setShowWelcome] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [verifyBannerDismissed, setVerifyBannerDismissed] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [branding, setBranding] = useState<BrandingConfig>(DEFAULT_BRANDING);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [metaConfig, setMetaConfig] = useState<MetaConfigStatus | null>(null);
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [availableAccounts, setAvailableAccounts] = useState<AvailableAccount[]>([]);
  const [videos, setVideos] = useState<VideoAsset[]>([]);
  const [posts, setPosts] = useState<SocialPostRecord[]>([]);

  const [createInitialVideo, setCreateInitialVideo] = useState<VideoAsset | null>(null);
  const [createInitialDraft, setCreateInitialDraft] = useState<SocialPostRecord | null>(null);
  const [createKey, setCreateKey] = useState(1);
  const [selectedPostForView, setSelectedPostForView] = useState<SocialPostRecord | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(() => getDriveAccessToken());
  const initialRoutedUidRef = useRef<string | null>(null);

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase(),
  );

  const routeAfterLogin = useCallback((signedInUser: User) => {
    if (
      signedInUser.emailVerified &&
      signedInUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
    ) {
      setActiveTab('admin');
    } else {
      setActiveTab('home');
    }
  }, []);

  // Sync branding CSS custom properties
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--brand-primary', branding.primaryColor);
    root.style.setProperty('--brand-secondary', branding.secondaryColor);
    root.style.setProperty('--brand-lavender', branding.lavenderColor);
  }, [branding]);

  const getAuthHeader = useCallback(async (): Promise<Record<string, string>> => {
    if (!auth.currentUser) return {};
    try {
      const token = await auth.currentUser.getIdToken();
      return token ? { Authorization: `Bearer ${token}` } : {};
    } catch {
      return {};
    }
  }, []);

  // Load public Meta configuration status
  const loadMetaConfig = useCallback(async () => {
    if (isStandaloneWithoutBackend()) {
      setMetaConfig(null);
      return;
    }
    try {
      const resp = await fetch(apiUrl('/api/meta/config'), { credentials: 'include' });
      const ct = resp.headers.get('content-type') || '';
      if (resp.ok && ct.includes('application/json')) {
        setMetaConfig((await resp.json()) as MetaConfigStatus);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  // Load sanitized connected & discovered device accounts from Express OAuth session
  const loadMetaAccounts = useCallback(async () => {
    if (isStandaloneWithoutBackend()) {
      return;
    }
    try {
      const resp = await fetch(apiUrl('/api/meta/accounts'), { credentials: 'include' });
      const ct = resp.headers.get('content-type') || '';
      if (resp.ok && ct.includes('application/json')) {
        const data = (await resp.json()) as {
          accounts?: ConnectedAccount[];
          availableAccounts?: AvailableAccount[];
        };
        setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
        setAvailableAccounts(Array.isArray(data.availableAccounts) ? data.availableAccounts : []);
      }
    } catch {
      // ignore
    }
  }, []);

  // Load public branding config using the single deduplicated startup Firestore read
  useEffect(() => {
    void loadMetaConfig();
    void loadMetaAccounts();
    void (async () => {
      try {
        const d = await getInitialBranding();
        if (d) {
          setBranding({
            appName: typeof d.appName === 'string' ? d.appName : DEFAULT_BRANDING.appName,
            bannerTitle:
              typeof d.bannerTitle === 'string' ? d.bannerTitle : DEFAULT_BRANDING.bannerTitle,
            bannerSubtitle:
              typeof d.bannerSubtitle === 'string'
                ? d.bannerSubtitle
                : DEFAULT_BRANDING.bannerSubtitle,
            primaryColor:
              typeof d.primaryColor === 'string' ? d.primaryColor : DEFAULT_BRANDING.primaryColor,
            secondaryColor:
              typeof d.secondaryColor === 'string'
                ? d.secondaryColor
                : DEFAULT_BRANDING.secondaryColor,
            lavenderColor:
              typeof d.lavenderColor === 'string'
                ? d.lavenderColor
                : DEFAULT_BRANDING.lavenderColor,
          });
        }
      } catch {
        // Fallback to default branding silently on public read failure
      }
    })();
  }, [loadMetaAccounts, loadMetaConfig]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setSavedAccounts(rememberAccountChoice(nextUser));
        setShowWelcome(false);
        if (initialRoutedUidRef.current !== nextUser.uid) {
          initialRoutedUidRef.current = nextUser.uid;
          routeAfterLogin(nextUser);
        }
        await loadUserData(nextUser);
      } else {
        initialRoutedUidRef.current = null;
        setVideos([]);
        setPosts([]);
        setSettings(DEFAULT_SETTINGS);
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeAfterLogin]);

  const loadUserData = async (currentUser: User) => {
    const uid = currentUser.uid;
    // 1. Profile & isolated private PII doc
    try {
      const profileRef = doc(db, 'users', uid);
      const profileSnap = await getDoc(profileRef);
      if (profileSnap.exists()) {
        const d = profileSnap.data();
        setSettings({
          displayName: typeof d.displayName === 'string' ? d.displayName : currentUser.displayName || '',
          photoURL: typeof d.photoURL === 'string' ? d.photoURL : currentUser.photoURL || '',
          defaultCaption: typeof d.defaultCaption === 'string' ? d.defaultCaption : '',
          defaultWhatsApp: typeof d.defaultWhatsApp === 'string' ? d.defaultWhatsApp : '',
          language: d.language === 'ur' || d.language === 'roman-ur' ? d.language : 'en',
          notifyOnPublish: typeof d.notifyOnPublish === 'boolean' ? d.notifyOnPublish : true,
          notifyOnFail: typeof d.notifyOnFail === 'boolean' ? d.notifyOnFail : true,
          defaultAccountIds: Array.isArray(d.defaultAccountIds) ? d.defaultAccountIds : [],
        });
      } else if (currentUser.emailVerified) {
        await setDoc(profileRef, {
          ownerId: uid,
          displayName: (currentUser.displayName || 'Creator').slice(0, 100),
          photoURL: (currentUser.photoURL || '').slice(0, 500),
          defaultCaption: '',
          defaultWhatsApp: '',
          language: 'en',
          notifyOnPublish: true,
          notifyOnFail: true,
          defaultAccountIds: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (currentUser.email) {
          await setDoc(doc(db, 'users', uid, 'private', 'info'), {
            ownerId: uid,
            email: currentUser.email.slice(0, 254),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setSettings({
          ...DEFAULT_SETTINGS,
          displayName: currentUser.displayName || 'Creator',
          photoURL: currentUser.photoURL || '',
        });
      } else {
        setSettings({
          ...DEFAULT_SETTINGS,
          displayName: currentUser.displayName || 'Creator',
          photoURL: currentUser.photoURL || '',
        });
      }
    } catch (err) {
      if (currentUser.emailVerified) {
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      } else {
        setSettings({
          ...DEFAULT_SETTINGS,
          displayName: currentUser.displayName || 'Creator',
          photoURL: currentUser.photoURL || '',
        });
      }
    }

    // 2. Videos
    try {
      const vq = query(
        collection(db, 'users', uid, 'videos'),
        orderBy('createdAt', 'desc'),
        limit(50),
      );
      const vsnap = await getDocs(vq);
      const loadedVideos: VideoAsset[] = vsnap.docs.map((docSnap) => {
        const d = docSnap.data();
        const serverVideoId = typeof d.serverVideoId === 'string' ? d.serverVideoId : '';
        return {
          id: docSnap.id,
          title: typeof d.title === 'string' ? d.title : 'Product Video',
          filename: typeof d.filename === 'string' ? d.filename : 'video.mp4',
          mimeType: typeof d.mimeType === 'string' ? d.mimeType : 'video/mp4',
          fileSizeBytes: typeof d.fileSizeBytes === 'number' ? d.fileSizeBytes : 0,
          durationSec: typeof d.durationSec === 'number' ? d.durationSec : 0,
          width: typeof d.width === 'number' ? d.width : 0,
          height: typeof d.height === 'number' ? d.height : 0,
          aspectRatio: typeof d.aspectRatio === 'string' ? d.aspectRatio : 'Unknown',
          thumbnailUrl: typeof d.thumbnailUrl === 'string' ? d.thumbnailUrl : '',
          serverVideoId,
          streamUrl: serverVideoId ? apiUrl(`/api/videos/${serverVideoId}/stream`) : '',
          source: d.source === 'videocraft' ? 'videocraft' : 'upload',
          mediaType: d.mediaType === 'image' ? 'image' : 'video',
          driveFileId: typeof d.driveFileId === 'string' ? d.driveFileId : '',
          driveWebViewLink: typeof d.driveWebViewLink === 'string' ? d.driveWebViewLink : '',
          fbValid: Boolean(d.fbValid),
          igValid: Boolean(d.igValid),
          ttValid: d.ttValid !== false,
          validationNote: typeof d.validationNote === 'string' ? d.validationNote : '',
          createdAt: d.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
        };
      });
      setVideos(loadedVideos);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/videos`);
    }

    // 3. Posts
    try {
      const pq = query(
        collection(db, 'users', uid, 'posts'),
        orderBy('createdAt', 'desc'),
        limit(50),
      );
      const psnap = await getDocs(pq);
      const loadedPosts: SocialPostRecord[] = psnap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          clientRequestId: typeof d.clientRequestId === 'string' ? d.clientRequestId : docSnap.id,
          videoId: typeof d.videoId === 'string' ? d.videoId : '',
          videoTitle: typeof d.videoTitle === 'string' ? d.videoTitle : 'Product Video',
          videoThumbnail: typeof d.videoThumbnail === 'string' ? d.videoThumbnail : '',
          productName: typeof d.productName === 'string' ? d.productName : '',
          productDescription: typeof d.productDescription === 'string' ? d.productDescription : '',
          price: typeof d.price === 'string' ? d.price : '',
          whatsappNumber: typeof d.whatsappNumber === 'string' ? d.whatsappNumber : '',
          websiteUrl: typeof d.websiteUrl === 'string' ? d.websiteUrl : '',
          hashtags: typeof d.hashtags === 'string' ? d.hashtags : '',
          captionCommon: typeof d.captionCommon === 'string' ? d.captionCommon : '',
          captionFacebook: typeof d.captionFacebook === 'string' ? d.captionFacebook : '',
          captionInstagram: typeof d.captionInstagram === 'string' ? d.captionInstagram : '',
          captionTikTok: typeof d.captionTikTok === 'string' ? d.captionTikTok : '',
          useSeparateCaptions: Boolean(d.useSeparateCaptions),
          captionLanguage:
            d.captionLanguage === 'ur' || d.captionLanguage === 'roman-ur'
              ? d.captionLanguage
              : 'en',
          targetAccountIds: Array.isArray(d.targetAccountIds) ? d.targetAccountIds : [],
          targetPlatforms: Array.isArray(d.targetPlatforms) ? d.targetPlatforms : [],
          status:
            d.status === 'published' ||
            d.status === 'scheduled' ||
            d.status === 'publishing' ||
            d.status === 'partial' ||
            d.status === 'failed'
              ? d.status
              : 'draft',
          scheduledAt: typeof d.scheduledAt === 'string' ? d.scheduledAt : '',
          timezone: typeof d.timezone === 'string' ? d.timezone : 'UTC',
          fbStatus: d.fbStatus || 'none',
          igStatus: d.igStatus || 'none',
          ttStatus: d.ttStatus || 'none',
          fbPostUrl: typeof d.fbPostUrl === 'string' ? d.fbPostUrl : '',
          igPostUrl: typeof d.igPostUrl === 'string' ? d.igPostUrl : '',
          ttPostUrl: typeof d.ttPostUrl === 'string' ? d.ttPostUrl : '',
          errorMessage: typeof d.errorMessage === 'string' ? d.errorMessage : '',
          jobId: typeof d.jobId === 'string' ? d.jobId : '',
          createdAt: d.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
          updatedAt: d.updatedAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
        };
      });
      setPosts(loadedPosts);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/posts`);
    }
  };

  const handleClearAuthMessages = () => {
    setAuthError(null);
    setAuthErrorCode(null);
    setAuthNotice(null);
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthErrorCode(null);
    setAuthNotice(null);

    if (isCapacitorNativeOrigin()) {
      setAuthErrorCode('apk/google-webview');
      setAuthError(
        'Inside the Android APK, Google blocks embedded WebView popups. Sign in directly below with your Gmail & Password (tap any saved Gmail chip below, or tap "Set / Reset Password" once if you created this Gmail via Google). Google 1-Tap chooser works on the Web App in Chrome.',
      );
      return;
    }

    setSigningIn(true);
    try {
      const result = await signInWithPopup(auth, googleSignInProvider);
      setSavedAccounts(rememberAccountChoice(result.user));
      initialRoutedUidRef.current = result.user.uid;
      setVerifyBannerDismissed(false);
      setShowWelcome(false);
      routeAfterLogin(result.user);
    } catch (err) {
      setAuthErrorCode(getFirebaseAuthCode(err) || null);
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleDriveAuthExpired = useCallback(() => {
    clearDriveAccessToken();
    setDriveToken(null);
  }, []);

  const handleConnectDrive = useCallback(async (): Promise<string | null> => {
    setDriveError(null);
    if (isCapacitorNativeOrigin()) {
      setDriveError(
        'Google Drive popup sign-in is blocked inside Android WebView. Open the Web App in Chrome to connect Google Drive backup; media editing and publishing still work normally inside the APK.',
      );
      return null;
    }
    try {
      const result = await signInWithPopup(auth, googleDriveProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setDriveAccessToken(credential.accessToken);
        setDriveToken(credential.accessToken);
        return credential.accessToken;
      }
      setDriveError('Google Drive permission was not granted. Please try again and allow Drive access.');
      return null;
    } catch (err) {
      setDriveError(formatFirebaseAuthError(err));
      return null;
    }
  }, []);

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthError(null);
    setAuthErrorCode(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      setSavedAccounts(rememberAccountChoice(cred.user));
      initialRoutedUidRef.current = cred.user.uid;
      setVerifyBannerDismissed(false);
      setShowWelcome(false);
      routeAfterLogin(cred.user);
    } catch (err) {
      setAuthErrorCode(getFirebaseAuthCode(err) || null);
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailSignUp = async (name: string, email: string, password: string) => {
    setAuthError(null);
    setAuthErrorCode(null);
    setAuthNotice(null);
    setSigningIn(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name) {
        await updateProfile(cred.user, { displayName: name });
      }
      setSavedAccounts(rememberAccountChoice(cred.user));
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // Non-fatal; user can resend from dashboard banner
      }
      initialRoutedUidRef.current = cred.user.uid;
      setVerifyBannerDismissed(false);
      setVerifyMessage(
        'Verification link sent! Open ONLY the latest email in your inbox, tap the link in Chrome, then tap Refresh Status.',
      );
      setShowWelcome(false);
      routeAfterLogin(cred.user);
    } catch (err) {
      setAuthErrorCode(getFirebaseAuthCode(err) || null);
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handlePasswordReset = async (email: string) => {
    setAuthError(null);
    setAuthErrorCode(null);
    setAuthNotice(null);
    if (!email) {
      setAuthError('Please enter your email address first, then tap "Forgot password?".');
      return;
    }
    setSigningIn(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setAuthNotice(
        `Password link sent to ${email}. Open the email (check Spam too) to set or reset your password, then sign in below.`,
      );
    } catch (err) {
      setAuthErrorCode(getFirebaseAuthCode(err) || null);
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setVerifyBusy(true);
    setVerifyMessage(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setVerifyMessage('Verification email resent! Please check your inbox.');
    } catch (err) {
      setVerifyMessage(formatFirebaseAuthError(err));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    setVerifyBusy(true);
    setVerifyMessage(null);
    try {
      await reload(auth.currentUser);
      if (auth.currentUser.emailVerified) {
        await auth.currentUser.getIdToken(true);
        setUser(auth.currentUser);
        await loadUserData(auth.currentUser);
        routeAfterLogin(auth.currentUser);
        setVerifyMessage('Email verified! Cloud sync is now active.');
      } else {
        setVerifyMessage('Email not verified yet. Open the link in your inbox and tap Refresh again.');
      }
    } catch (err) {
      setVerifyMessage(formatFirebaseAuthError(err));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      if (!isStandaloneWithoutBackend()) {
        await fetch(apiUrl('/api/auth/logout'), { method: 'POST', credentials: 'include' });
      }
    } catch {
      // ignore
    }
    await signOut(auth);
    clearDriveAccessToken();
    resetDriveFolderCache();
    setDriveToken(null);
    initialRoutedUidRef.current = null;
    setAccounts([]);
    setAvailableAccounts([]);
    setAuthError(null);
    setAuthNotice(null);
    setVerifyMessage(null);
    setShowWelcome(true);
    setActiveTab('home');
  };

  const handleDisconnectAccount = async (accountId: string) => {
    const resp = await fetch(apiUrl('/api/meta/accounts/disconnect'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        accounts?: ConnectedAccount[];
        availableAccounts?: AvailableAccount[];
      };
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      setAvailableAccounts(Array.isArray(data.availableAccounts) ? data.availableAccounts : []);
    }
  };

  const handleToggleAccountConnection = async (
    accountId: string,
    action: 'connect' | 'disconnect',
  ) => {
    const resp = await fetch(apiUrl('/api/meta/accounts/select'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId, action }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        accounts?: ConnectedAccount[];
        availableAccounts?: AvailableAccount[];
      };
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      setAvailableAccounts(Array.isArray(data.availableAccounts) ? data.availableAccounts : []);
    }
  };

  const handleConnectAllAccounts = async (accountIds: string[]) => {
    const resp = await fetch(apiUrl('/api/meta/accounts/select'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountIds }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        accounts?: ConnectedAccount[];
        availableAccounts?: AvailableAccount[];
      };
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      setAvailableAccounts(Array.isArray(data.availableAccounts) ? data.availableAccounts : []);
    }
  };

  const handleAddVideo = async (video: VideoAsset) => {
    setVideos((prev) => [video, ...prev.filter((v) => v.id !== video.id)]);
    if (user && user.emailVerified) {
      const safeId = sanitizeDocId(video.id);
      try {
        await setDoc(doc(db, 'users', user.uid, 'videos', safeId), {
          ownerId: user.uid,
          title: video.title.slice(0, 120),
          filename: video.filename.slice(0, 200),
          mimeType: video.mimeType.slice(0, 64),
          fileSizeBytes: video.fileSizeBytes,
          durationSec: video.durationSec,
          width: video.width,
          height: video.height,
          aspectRatio: video.aspectRatio.slice(0, 24),
          thumbnailUrl: video.thumbnailUrl.slice(0, 150000),
          serverVideoId: video.serverVideoId.slice(0, 128),
          source: video.source,
          mediaType: video.mediaType === 'image' ? 'image' : 'video',
          driveFileId: (video.driveFileId || '').slice(0, 200),
          driveWebViewLink: (video.driveWebViewLink || '').slice(0, 500),
          fbValid: video.fbValid,
          igValid: video.igValid,
          ttValid: video.ttValid !== false,
          validationNote: video.validationNote.slice(0, 300),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/videos/${safeId}`);
      }
    }
  };

  const handleUpdateVideo = async (video: VideoAsset) => {
    setVideos((prev) => prev.map((v) => (v.id === video.id ? video : v)));
    if (user && user.emailVerified) {
      const safeId = sanitizeDocId(video.id);
      try {
        await updateDoc(doc(db, 'users', user.uid, 'videos', safeId), {
          title: video.title.slice(0, 120),
          filename: video.filename.slice(0, 200),
          mimeType: video.mimeType.slice(0, 64),
          fileSizeBytes: video.fileSizeBytes,
          durationSec: video.durationSec,
          width: video.width,
          height: video.height,
          aspectRatio: video.aspectRatio.slice(0, 24),
          thumbnailUrl: video.thumbnailUrl.slice(0, 150000),
          serverVideoId: video.serverVideoId.slice(0, 128),
          mediaType: video.mediaType === 'image' ? 'image' : 'video',
          driveFileId: (video.driveFileId || '').slice(0, 200),
          driveWebViewLink: (video.driveWebViewLink || '').slice(0, 500),
          fbValid: video.fbValid,
          igValid: video.igValid,
          ttValid: video.ttValid !== false,
          validationNote: video.validationNote.slice(0, 300),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/videos/${safeId}`);
      }
    }
  };

  const handleRenameVideo = async (videoId: string, newTitle: string) => {
    const target = videos.find((v) => v.id === videoId);
    setVideos((prev) =>
      prev.map((v) => (v.id === videoId ? { ...v, title: newTitle } : v)),
    );
    if (target?.driveFileId && driveToken) {
      try {
        await renameDriveFile(driveToken, target.driveFileId, newTitle);
      } catch (err) {
        if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
          handleDriveAuthExpired();
        }
      }
    }
    if (user && user.emailVerified) {
      const safeId = sanitizeDocId(videoId);
      try {
        await updateDoc(doc(db, 'users', user.uid, 'videos', safeId), {
          title: newTitle.slice(0, 120),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/videos/${safeId}`);
      }
    }
  };

  const handleDeleteVideo = async (video: VideoAsset) => {
    setVideos((prev) => prev.filter((v) => v.id !== video.id));
    if (video.driveFileId && driveToken) {
      try {
        await deleteDriveFile(driveToken, video.driveFileId);
      } catch (err) {
        if (err instanceof Error && err.message === 'DRIVE_AUTH_EXPIRED') {
          handleDriveAuthExpired();
        }
      }
    }
    if (video.serverVideoId && !isStandaloneWithoutBackend()) {
      const headers = await getAuthHeader();
      void fetch(apiUrl(`/api/videos/${encodeURIComponent(video.serverVideoId)}`), {
        method: 'DELETE',
        headers,
      });
    }
    if (user && user.emailVerified) {
      const safeId = sanitizeDocId(video.id);
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'videos', safeId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/videos/${safeId}`);
      }
    }
  };

  const handleSavePost = async (post: SocialPostRecord) => {
    setPosts((prev) => {
      const idx = prev.findIndex((p) => p.id === post.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = post;
        return next;
      }
      return [post, ...prev];
    });

    if (user && user.emailVerified) {
      const safeId = sanitizeDocId(post.id);
      const docRef = doc(db, 'users', user.uid, 'posts', safeId);
      try {
        const existing = await getDoc(docRef);
        const payload = {
          videoId: post.videoId.slice(0, 128),
          videoTitle: post.videoTitle.slice(0, 120),
          videoThumbnail: post.videoThumbnail.slice(0, 150000),
          productName: post.productName.slice(0, 120),
          productDescription: post.productDescription.slice(0, 2000),
          price: post.price.slice(0, 64),
          whatsappNumber: post.whatsappNumber.slice(0, 32),
          websiteUrl: post.websiteUrl.slice(0, 500),
          hashtags: post.hashtags.slice(0, 600),
          captionCommon: post.captionCommon.slice(0, 2200),
          captionFacebook: post.captionFacebook.slice(0, 2200),
          captionInstagram: post.captionInstagram.slice(0, 2200),
          captionTikTok: post.captionTikTok.slice(0, 2200),
          useSeparateCaptions: post.useSeparateCaptions,
          captionLanguage: post.captionLanguage,
          targetAccountIds: post.targetAccountIds.slice(0, 20),
          targetPlatforms: post.targetPlatforms.slice(0, 5),
          status: post.status,
          scheduledAt: post.scheduledAt.slice(0, 64),
          timezone: post.timezone.slice(0, 64),
          fbStatus: post.fbStatus,
          igStatus: post.igStatus,
          ttStatus: post.ttStatus,
          fbPostUrl: post.fbPostUrl.slice(0, 500),
          igPostUrl: post.igPostUrl.slice(0, 500),
          ttPostUrl: post.ttPostUrl.slice(0, 500),
          errorMessage: post.errorMessage.slice(0, 500),
          jobId: post.jobId.slice(0, 128),
          updatedAt: serverTimestamp(),
        };

        if (existing.exists()) {
          if (existing.data().status !== 'published') {
            await updateDoc(docRef, payload);
          }
        } else {
          await setDoc(docRef, {
            ownerId: user.uid,
            clientRequestId: post.clientRequestId.slice(0, 128),
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/posts/${safeId}`);
      }
    }
  };

  const handleDeletePost = async (postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    if (user && user.emailVerified) {
      const safeId = sanitizeDocId(postId);
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'posts', safeId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/posts/${safeId}`);
      }
    }
  };

  const handleRetryJob = async (post: SocialPostRecord) => {
    if (!post.jobId) return;
    await fetch(apiUrl('/api/publish/retry'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId: post.jobId }),
    });
    setActiveTab('posts');
  };

  const handleSaveSettings = async (next: UserSettings) => {
    setSettings(next);
    if (user && user.emailVerified) {
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          displayName: next.displayName.slice(0, 100),
          photoURL: next.photoURL.slice(0, 500),
          defaultCaption: next.defaultCaption.slice(0, 2200),
          defaultWhatsApp: next.defaultWhatsApp.slice(0, 32),
          language: next.language,
          notifyOnPublish: next.notifyOnPublish,
          notifyOnFail: next.notifyOnFail,
          defaultAccountIds: next.defaultAccountIds.slice(0, 20),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    }
  };

  const handleSaveBranding = async (next: BrandingConfig) => {
    setBranding(next);
    if (user && isAdmin) {
      try {
        await setDoc(doc(db, 'appConfig', 'branding'), {
          appName: next.appName.slice(0, 60),
          bannerTitle: next.bannerTitle.slice(0, 120),
          bannerSubtitle: next.bannerSubtitle.slice(0, 240),
          primaryColor: next.primaryColor,
          secondaryColor: next.secondaryColor,
          lavenderColor: next.lavenderColor,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'appConfig/branding');
      }
    }
  };

  const openCreatePost = (video: VideoAsset | null = null, draft: SocialPostRecord | null = null) => {
    setCreateInitialVideo(video);
    setCreateInitialDraft(draft);
    setCreateKey((k) => k + 1);
    setActiveTab('create');
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <div className="text-center space-y-3">
          <SocialPostLogoMark
            className="mx-auto h-12 w-12 animate-pulse"
            primaryColor={branding.primaryColor}
            secondaryColor={branding.secondaryColor}
          />
          <p className="text-sm font-medium text-[#17152B]/65">Loading {branding.appName}...</p>
        </div>
      </div>
    );
  }

  if (showWelcome || !user) {
    return (
      <WelcomeScreen
        branding={branding}
        signingIn={signingIn}
        authError={authError}
        authErrorCode={authErrorCode}
        authNotice={authNotice}
        savedAccounts={savedAccounts}
        onClearMessages={handleClearAuthMessages}
        onGoogleSignIn={() => void handleGoogleSignIn()}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onPasswordReset={handlePasswordReset}
      />
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#17152B] flex">
      {/* Desktop / Tablet Sidebar Navigation */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 bg-white sticky top-0 h-screen px-4 py-6">
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className="flex items-center gap-2.5 px-2 text-left"
        >
          <SocialPostLogoMark
            className="h-9 w-9 shrink-0"
            primaryColor={branding.primaryColor}
            secondaryColor={branding.secondaryColor}
          />
          <span className="font-display text-lg font-extrabold tracking-tight text-[#17152B] truncate">
            {branding.appName}
          </span>
        </button>

        <nav className="mt-8 flex-1 space-y-1.5" aria-label="Primary navigation">
          {BOTTOM_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => (item.id === 'create' ? openCreatePost() : setActiveTab(item.id))}
                style={active ? { backgroundColor: branding.lavenderColor, color: branding.primaryColor } : undefined}
                className={`min-h-[46px] w-full rounded-2xl px-3.5 text-sm font-semibold flex items-center gap-3 transition-colors whitespace-nowrap ${
                  active ? '' : 'text-[#17152B]/70 hover:bg-slate-50 hover:text-[#17152B]'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="my-4 border-t border-slate-100" />

          <button
            type="button"
            onClick={() => setActiveTab('videos')}
            style={
              activeTab === 'videos'
                ? { backgroundColor: branding.lavenderColor, color: branding.primaryColor }
                : undefined
            }
            className={`min-h-[44px] w-full rounded-2xl px-3.5 text-sm font-semibold flex items-center gap-3 transition-colors whitespace-nowrap ${
              activeTab === 'videos'
                ? ''
                : 'text-[#17152B]/70 hover:bg-slate-50 hover:text-[#17152B]'
            }`}
          >
            <Film className="h-5 w-5 shrink-0" />
            <span>Video Library</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('setup')}
            style={
              activeTab === 'setup'
                ? { backgroundColor: branding.lavenderColor, color: branding.primaryColor }
                : undefined
            }
            className={`min-h-[44px] w-full rounded-2xl px-3.5 text-sm font-semibold flex items-center gap-3 transition-colors whitespace-nowrap ${
              activeTab === 'setup'
                ? ''
                : 'text-[#17152B]/70 hover:bg-slate-50 hover:text-[#17152B]'
            }`}
          >
            <BookOpen className="h-5 w-5 shrink-0" />
            <span>Setup Guide</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              style={
                activeTab === 'admin'
                  ? { backgroundColor: branding.lavenderColor, color: branding.primaryColor }
                  : undefined
              }
              className={`min-h-[44px] w-full rounded-2xl px-3.5 text-sm font-semibold flex items-center gap-3 transition-colors whitespace-nowrap ${
                activeTab === 'admin'
                  ? ''
                  : 'text-[#17152B]/70 hover:bg-slate-50 hover:text-[#17152B]'
              }`}
            >
              <Shield className="h-5 w-5 shrink-0" />
              <span>Admin Panel</span>
            </button>
          )}
        </nav>

        <div className="pt-4 border-t border-slate-100">
          {user ? (
            <div className="px-2">
              <p className="truncate text-xs font-bold text-[#17152B]">
                {user.displayName || 'Account'}
              </p>
              <p className="truncate text-[11px] text-[#17152B]/55">{user.email}</p>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowWelcome(true)}
              style={{ backgroundColor: branding.primaryColor }}
              className="min-h-[44px] w-full rounded-xl text-xs font-semibold text-white"
            >
              Sign In
            </button>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile Top Header (3-zone clean contract) */}
        <header className="lg:hidden sticky top-0 z-30 h-[54px] bg-white/95 backdrop-blur-md border-b border-slate-100 px-4 flex items-center justify-between gap-4 pt-safe">
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <SocialPostLogoMark
              className="h-7 w-7"
              primaryColor={branding.primaryColor}
              secondaryColor={branding.secondaryColor}
            />
            <span className="font-display text-base font-extrabold text-[#17152B]">
              {branding.appName}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('videos')}
            className="min-h-[38px] rounded-xl bg-[#F5F3FF] px-3 text-xs font-semibold text-[#17152B] whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <Film className="h-4 w-4" style={{ color: branding.primaryColor }} />
            <span>Library</span>
          </button>
        </header>

        {/* Active View Content */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 lg:px-8 pt-5 pb-24 lg:pb-10">
          {driveError && (
            <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 p-4 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-5 w-5 shrink-0 text-red-600 mt-0.5" />
                <p className="text-xs sm:text-sm text-red-800 leading-relaxed">{driveError}</p>
              </div>
              <button
                type="button"
                aria-label="Dismiss Drive alert"
                onClick={() => setDriveError(null)}
                className="min-h-[34px] min-w-[34px] rounded-xl text-red-600 hover:bg-red-100 flex items-center justify-center shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {user && !user.emailVerified && !verifyBannerDismissed && (
            <div className="mb-5 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-[#17152B]">
                    {user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
                      ? `Verify admin email (${user.email}) to unlock Admin Panel & Cloud Sync`
                      : 'Verify your email to enable cloud sync'}
                  </p>
                  <p className="text-xs text-[#17152B]/75">
                    {verifyMessage ||
                      `Open the newest verification email sent to ${user.email} in Chrome (if an older link says invalid, tap Resend Email), then tap Refresh Status.`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={() => void handleResendVerification()}
                  className="min-h-[38px] rounded-xl border border-amber-300 bg-white px-3 text-xs font-semibold text-[#17152B] hover:bg-amber-100 disabled:opacity-60"
                >
                  Resend Email
                </button>
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={() => void handleRefreshVerification()}
                  style={{ backgroundColor: branding.primaryColor }}
                  className="min-h-[38px] rounded-xl px-3 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${verifyBusy ? 'animate-spin' : ''}`} />
                  <span>Refresh Status</span>
                </button>
                <button
                  type="button"
                  aria-label="Dismiss reminder"
                  onClick={() => setVerifyBannerDismissed(true)}
                  className="min-h-[38px] min-w-[34px] rounded-xl text-[#17152B]/60 hover:bg-amber-100 flex items-center justify-center"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {activeTab === 'home' && (
            <HomeView
              branding={branding}
              accounts={accounts}
              posts={posts}
              videosCount={videos.length}
              metaConfig={metaConfig}
              onNavigate={setActiveTab}
              onCreateNewPost={() => openCreatePost()}
              onOpenPost={(post) => {
                setSelectedPostForView(post);
                setActiveTab('posts');
              }}
            />
          )}

          {activeTab === 'accounts' && (
            <AccountsView
              branding={branding}
              metaConfig={metaConfig}
              accounts={accounts}
              availableAccounts={availableAccounts}
              onRefreshAccounts={loadMetaAccounts}
              onDisconnectAccount={handleDisconnectAccount}
              onToggleAccountConnection={handleToggleAccountConnection}
              onConnectAllAccounts={handleConnectAllAccounts}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'videos' && (
            <VideoLibraryView
              branding={branding}
              videos={videos}
              driveToken={driveToken}
              onConnectDrive={handleConnectDrive}
              onDriveAuthExpired={handleDriveAuthExpired}
              onAddVideo={handleAddVideo}
              onUpdateVideo={handleUpdateVideo}
              onRenameVideo={handleRenameVideo}
              onDeleteVideo={handleDeleteVideo}
              onSelectForPost={(video) => openCreatePost(video, null)}
              getAuthHeader={getAuthHeader}
            />
          )}

          {activeTab === 'create' && (
            <CreatePostWizard
              key={createKey}
              branding={branding}
              settings={settings}
              accounts={accounts}
              videos={videos}
              metaConfig={metaConfig}
              initialVideo={createInitialVideo}
              initialDraft={createInitialDraft}
              driveToken={driveToken}
              onDriveAuthExpired={handleDriveAuthExpired}
              onAddVideo={handleAddVideo}
              onSavePost={handleSavePost}
              onNavigate={setActiveTab}
              getAuthHeader={getAuthHeader}
            />
          )}

          {activeTab === 'posts' && (
            <MyPostsView
              branding={branding}
              posts={posts}
              initialSelectedPost={selectedPostForView}
              onEditDraft={(post) => openCreatePost(null, post)}
              onDeletePost={handleDeletePost}
              onRetryJob={handleRetryJob}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              branding={branding}
              settings={settings}
              accounts={accounts}
              userEmail={user?.email || null}
              isAdmin={isAdmin}
              isSignedIn={Boolean(user)}
              onSaveSettings={handleSaveSettings}
              onNavigate={setActiveTab}
              onSignIn={() => setShowWelcome(true)}
              onLogout={() => void handleLogout()}
              onBackendUrlUpdated={() => {
                void loadMetaConfig();
                void loadMetaAccounts();
              }}
              getAuthHeader={getAuthHeader}
            />
          )}

          {activeTab === 'setup' && (
            <SetupGuideView branding={branding} metaConfig={metaConfig} />
          )}

          {activeTab === 'admin' && (
            <AdminPanelView
              branding={branding}
              isAdmin={isAdmin}
              onSaveBranding={handleSaveBranding}
              getAuthHeader={getAuthHeader}
            />
          )}
        </main>

        {/* Mobile Bottom Navigation Bar (5 required tabs) */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 h-16 pb-safe"
        >
          {BOTTOM_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => (item.id === 'create' ? openCreatePost() : setActiveTab(item.id))}
                style={active ? { color: branding.primaryColor } : undefined}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'font-bold' : 'text-[#17152B]/60'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] leading-none whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppInner />
    </ErrorBoundary>
  );
}
