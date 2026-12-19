/**
 * h173k Wallet - PWA Cryptocurrency Wallet
 * Single-token wallet dedicated to h173k on Solana
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { version as APP_VERSION } from '../package.json'
import { Connection, PublicKey, Transaction, LAMPORTS_PER_SOL, SystemProgram } from '@solana/web3.js'
import { 
  TOKEN_PROGRAM_ID, 
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddress,
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  getAccount
} from '@solana/spl-token'

// Crypto & Auth
import { 
  sessionWallet, 
  walletExists, 
  generateMnemonic, 
  validateMnemonic,
  importWallet, 
  storeEncryptedWallet,
  exportMnemonic,
  deleteWallet,
  deriveKeypairFromMnemonic
} from './crypto/wallet'
import { 
  setupPIN, 
  verifyPIN, 
  isPINSetup,
  checkBiometricSupport,
  setupBiometric,
  authenticateBiometric,
  isBiometricSetup,
  removeBiometric,
  isLockedOut
} from './crypto/auth'

// Components
import { QRCodeGenerator, QRCodeScanner } from './components/QRCode'
import { installBackgroundLock, duringCriticalOperation } from './crypto/backgroundLock'
import { installScrollResetOnReturn, scrollAppToTop } from './scrollReset'
import { fetchWalletBalances } from './rpcBatch'
import { usePageVisible } from './usePageVisible'

// Hooks
import { useSwap } from './hooks/useSwap'
import { useUsdtSwap, beginSendAsUsdt, endSendAsUsdt, isSendAsUsdtInFlight } from './hooks/useUsdtSwap'
import { useEscrowProgram, payReferralBonusSafe } from './hooks/useEscrow'

// Lottery (Win h173k)
import LotteryView from './lottery/LotteryView'
import {
  fetchStakingState, lookupBonusCode, sendStake, sendUnstake, sendClaimProfit,
  stakingErrorName, USER_STAKE_RENT_SOL,
} from './staking/staking'
import {
  positionSummary, computeApy, sharesToUnstake, sharesForAmount, simulateSync,
  parseAmountToRaw, rawToNumber, rawToInputString, U64_MAX, MIN_APY,
  formatRawExact, coversWholeStake, UNSTAKE_ALL_TOLERANCE,
} from './staking/stakingMath'
import './lottery/lottery.css'

// P2P Marketplace
import P2PMarketplace from './p2p/P2PMarketplace'
import { getP2PProfile, saveP2PProfile, isP2POnboarded } from './p2p/useP2P'

// Messenger (E2E encrypted)
import MessengerView from './messenger/MessengerView'
import {
  store as messengerStore,
  scanIncomingMessages,
  getNotificationsEnabled,
  setNotificationsEnabled,
  getTxNotificationsEnabled,
  setTxNotificationsEnabled,
  showAppNotification,
  scanLockedNotifications,
} from './messenger/messenger'
import { getGroupInviteFromURL, clearGroupInviteFromURL } from './messenger/groups'

// Constants & Utils
import { TOKEN_MINT, TOKEN_DECIMALS, getRpcEndpoint, saveRpcEndpoint, isRpcConfigured, validateRpcEndpoint, DEFAULT_RPC_ENDPOINT, OfferStatus, getReplenishSettings, saveReplenishSettings, DEFAULT_REPLENISH_SETTINGS, getSponsorAccounts, saveSponsorAccounts, WSOL_ATA_RENT as WSOL_ATA_RENT_CONST, MIN_SWAP_PRIORITY_FEE, MIN_TRIGGER_THRESHOLD, MIN_REPLENISH_TO, getH173KDecimals, saveH173KDecimals, getAutoLockSeconds, saveAutoLockSeconds, DEFAULT_AUTO_LOCK_SECONDS, getReceiveWarnAck, saveReceiveWarnAck, USDT_MINT, USDT_DECIMALS, MIN_USDT_AUTO_CONVERT, getUsdtPriceImpactGuard, saveUsdtPriceImpactGuard, getStakingPanelOpen, saveStakingPanelOpen, getLockOnLeave, saveLockOnLeave, getPrivacyMode, savePrivacyMode, clampUsdtPriceImpactPct, DEFAULT_MAX_USDT_PRICE_IMPACT_PCT, MIN_USDT_PRICE_IMPACT_PCT, MAX_USDT_PRICE_IMPACT_PCT, USDT_PRICE_IMPACT_STEP } from './constants'
import { useTokenPrice } from './usePrice'
import { withConfirmFallback, installRpcNoticeFilter } from './confirmFallback'
import { 
  formatNumber, 
  formatSmartNumber,
  formatH173K,
  formatUSD, 
  shortenAddress, 
  copyToClipboard,
  fromTokenAmount,
  generateCode,
  getStatusInfo,
  parseOfferStatus,
  canCancelOffer,
  canReleaseOffer,
  canBurnOffer,
  hasAlreadyConfirmed,
  getSellerIndexPDA,
  getBuyerIndexPDA,
  normalizeDecimalInput,
  blockNonDecimalKeys,
} from './utils'

import './App.css'

// Internationalization (i18n)
import { useTranslation } from './i18n'

// Referral System
import { 
  getReferralFromURL, 
  storeReferrer, 
  getReferrer, 
  hasReferrer,
  clearReferrer,
  storeLastKnownPrice,
  calculateReferralBonusLamports,
  generateReferralLink,
  getReferralBonusInfo
} from './referral'

// P2P offer deep links
import { getOfferLinkFromURL, clearOfferLinkFromURL, isIOS as detectIOS } from './p2p/deeplink'

const MIN_SOL_BALANCE = 0.015

// ========== PWA HELPERS ==========
function isMobileDevice() {
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
    (window.innerWidth <= 768 && 'ontouchstart' in window)
}

function isStandaloneMode() {
  // iOS Safari
  if (window.navigator.standalone === true) return true
  // Android Chrome, other browsers
  if (window.matchMedia('(display-mode: standalone)').matches) return true
  if (window.matchMedia('(display-mode: fullscreen)').matches) return true
  return false
}

// ========== INSTALL PROMPT SCREEN ==========
function InstallPromptScreen({ offerLink }) {
  const { t } = useTranslation()
  const [isIOS, setIsIOS] = useState(false)
  
  useEffect(() => {
    setIsIOS(/iPhone|iPad|iPod/i.test(navigator.userAgent))
  }, [])
  
  return (
    <div className="install-prompt-screen">
      <div className="install-content">
        <div className="install-logo">
          <img src="/logo.png" alt="h173k" className="logo-img large" />
        </div>
        <h1 className="install-title">{t('install.title')}</h1>
        <p className="install-subtitle">
          {t('install.subtitle')}
        </p>

        {offerLink && (
          <div className="install-note">
            <span className="note-icon">🔗</span>
            <p>{offerLink.currency
              ? t('install.offerLinkNotice', { code: offerLink.currency })
              : t('install.offerLinkNoticeGeneric')}</p>
          </div>
        )}
        
        <div className="install-instructions">
          {isIOS ? (
            <>
              <div className="install-step">
                <span className="step-number">1</span>
                <span>{t('install.tapThe')} <strong>{t('install.share')}</strong> <ShareIcon /></span>
              </div>
              <div className="install-step">
                <span className="step-number">2</span>
                <span>{t('install.scrollAndTap')} <strong>{t('install.addToHomeScreen')}</strong></span>
              </div>
              <div className="install-step">
                <span className="step-number">3</span>
                <span>{t('install.tap')} <strong>{t('install.add')}</strong> {t('install.toConfirm')}</span>
              </div>
            </>
          ) : (
            <>
              <div className="install-step">
                <span className="step-number">1</span>
                <span>{t('install.tapThe')} <strong>{t('install.menu')}</strong> <MenuIcon /></span>
              </div>
              <div className="install-step">
                <span className="step-number">2</span>
                <span>{t('install.select')} <strong>{t('install.addToHomeScreenLower')}</strong> {t('install.or')} <strong>{t('install.installApp')}</strong></span>
              </div>
              <div className="install-step">
                <span className="step-number">3</span>
                <span>{t('install.tap')} <strong>{t('install.install')}</strong> {t('install.toConfirm')}</span>
              </div>
            </>
          )}
        </div>
        
        <div className="install-note">
          <span className="note-icon">🔒</span>
          <p>{t('install.note')}</p>
        </div>
      </div>
    </div>
  )
}

function ShareIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: 'middle', marginLeft: '4px' }}>
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <polyline points="16 6 12 2 8 6" />
      <line x1="12" y1="2" x2="12" y2="15" />
    </svg>
  )
}

function MenuIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: 'middle', marginLeft: '4px' }}>
      <circle cx="12" cy="12" r="1" />
      <circle cx="12" cy="5" r="1" />
      <circle cx="12" cy="19" r="1" />
    </svg>
  )
}

// ========== MAIN APP ==========
function App() {
  // Subscribe to the active language so the app re-renders on language change.
  const { t } = useTranslation()
  const [connection, setConnection] = useState(null)
  const [rpcVersion, setRpcVersion] = useState(0)
  const [requiresInstall, setRequiresInstall] = useState(false)
  const [checkComplete, setCheckComplete] = useState(false)
  
  useEffect(() => {
    // Check if running on mobile and not in standalone mode
    const mobile = isMobileDevice()
    const standalone = isStandaloneMode()
    setRequiresInstall(mobile && !standalone)
    setCheckComplete(true)
    
    // Lock orientation to portrait (works on Android PWA)
    if (screen.orientation && screen.orientation.lock) {
      screen.orientation.lock('portrait').catch(() => {
        // Silently fail - not supported on all devices/browsers
      })
    }
  }, [])
  
  useEffect(() => {
    // Do not connect until the user has configured an RPC endpoint.
    // Without an RPC set, the app must not proceed.
    if (checkComplete && !requiresInstall && isRpcConfigured()) {
      // Wrap the connection so confirmations poll over HTTP as well as over the
      // websocket. Providers whose `signatureSubscribe` works (QuickNode, Helius)
      // are unaffected — the websocket still settles first. See confirmFallback.js.
      installRpcNoticeFilter()
      const conn = withConfirmFallback(new Connection(getRpcEndpoint(), 'confirmed'))
      setConnection(conn)
    }
  }, [rpcVersion, checkComplete, requiresInstall])
  
  const handleRpcChange = useCallback(() => {
    setConnection(null)
    setRpcVersion(v => v + 1)
  }, [])

  // P2P offer deep link opened on iOS: link-opening isn't supported there, so we show
  // an explanatory notice no matter which screen is up (install prompt, lock, app…).
  // This lives at the top level on purpose — WalletApp isn't mounted on the iOS install
  // screen, so a notice inside it would never appear.
  const [iosNotice, setIosNotice] = useState(() => {
    try { const l = getOfferLinkFromURL(); return (l && detectIOS()) ? l : null } catch { return null }
  })
  // Offer link present in the URL (any platform) — used to explain on the install
  // screen that the link points at a P2P offer and the app must be installed/opened.
  const offerLinkInUrl = useMemo(() => { try { return getOfferLinkFromURL() } catch { return null } }, [])
  useEffect(() => {
    if (iosNotice) clearOfferLinkFromURL()
  }, [iosNotice])

  const iosNoticeModal = iosNotice ? (
    <div className="p2p-modal-overlay" onClick={() => setIosNotice(null)}>
      <div className="p2p-modal" onClick={(e) => e.stopPropagation()}>
        <div className="p2p-modal-head"><h3>{t('p2p.linkIosTitle')}</h3></div>
        <div className="escrow-info-card">
          <p>{iosNotice.currency
            ? t('p2p.linkIosBody', { code: iosNotice.currency })
            : t('p2p.linkIosBodyGeneric')}</p>
        </div>
        <button className="btn btn-action" onClick={() => setIosNotice(null)}>{t('common.done')}</button>
      </div>
    </div>
  ) : null
  
  // Show loading until check is complete
  if (!checkComplete) {
    return (
      <>
        <div className="landscape-overlay">
          <div className="rotate-icon">📱</div>
          <h2>{t('orientation.title')}</h2>
          <p>{t('orientation.subtitle')}</p>
        </div>
        <div className="app-background"><div className="light-streak" /></div>
        <div className="app-container">
          <LoadingScreen message={t('loading.generic')} />
        </div>
        {iosNoticeModal}
      </>
    )
  }
  
  // Show install prompt if on mobile and not standalone
  if (requiresInstall) {
    return (
      <>
        <div className="landscape-overlay">
          <div className="rotate-icon">📱</div>
          <h2>{t('orientation.title')}</h2>
          <p>{t('orientation.subtitle')}</p>
        </div>
        <div className="app-background"><div className="light-streak" /></div>
        <div className="app-container">
          <InstallPromptScreen offerLink={offerLinkInUrl} />
        </div>
        {iosNoticeModal}
      </>
    )
  }
  
  return (
    <>
      <div className="landscape-overlay">
        <div className="rotate-icon">📱</div>
        <h2>{t('orientation.title')}</h2>
        <p>{t('orientation.subtitle')}</p>
      </div>
      <div className="app-background"><div className="light-streak" /></div>
      <div className="app-container">
        {!isRpcConfigured()
          ? <WalletApp connection={null} onRpcChange={handleRpcChange} />
          : (!connection ? <LoadingScreen message={t('loading.connecting')} /> : <WalletApp connection={connection} onRpcChange={handleRpcChange} />)}
      </div>
      {iosNoticeModal}
    </>
  )
}

// ========== WALLET APP ==========
function WalletApp({ connection, onRpcChange }) {
  const { t } = useTranslation()
  const [initialized, setInitialized] = useState(false)
  const [hasWallet, setHasWallet] = useState(false)
  const [isUnlocked, setIsUnlocked] = useState(false)
  const [publicKey, setPublicKey] = useState(null)
  const [loading, setLoading] = useState(true)
  const [balance, setBalance] = useState(() => {
    try {
      const cached = localStorage.getItem('h173k_cached_balance')
      return cached ? parseFloat(cached) : 0
    } catch { return 0 }
  })
  const [solBalance, setSolBalance] = useState(() => {
    try {
      const cached = localStorage.getItem('h173k_cached_sol_balance')
      return cached ? parseFloat(cached) : 0
    } catch { return 0 }
  })
  const [currentView, setCurrentView] = useState('main')
  const [toast, setToast] = useState(null)
  const [h173kDecimals, setH173kDecimals] = useState(() => getH173KDecimals())
  const [messengerUnread, setMessengerUnread] = useState(() => {
    try { return messengerStore.getTotalUnread() } catch { return 0 }
  })
  // When set, the messenger opens directly on this peer's thread (e.g. from P2P).
  const [messengerTarget, setMessengerTarget] = useState(null)
  const [sendTarget, setSendTarget] = useState(null)
  // Where to go once a tip has been sent (or abandoned): back to the chat it
  // was started from, rather than dropping the user on the home screen.
  const [sendReturn, setSendReturn] = useState(null)
  // Last seen h173k balance, used to detect incoming transfers for notifications.
  const prevH173kRef = useRef(null)
  // Holds the latest USDT auto-convert routine so fetchBalances can invoke it on every
  // balance refresh (automatic interval, manual button, or pull-to-refresh) without a
  // separate timer and without a dependency cycle.
  const checkAndConvertUsdtRef = useRef(null)

  // Open the messenger focused on a specific peer, ensuring the thread exists.
  const openMessengerWith = useCallback((address, suggestedName) => {
    try {
      const existing = messengerStore.getThread(address)
      messengerStore.addContact(address, existing ? null : (suggestedName || ''))
    } catch {}
    setMessengerTarget(address)
    setCurrentView('messenger')
  }, [])

  // Open the send screen with the recipient already filled in — used by the
  // messenger's "tip" action. Only the address is carried over; the amount and
  // every validation step stay exactly as they are for a normal transfer.
  const openSendWith = useCallback((address, returnTo) => {
    if (!address) return
    setSendTarget(address)
    setSendReturn(returnTo || null)
    setCurrentView('send')
  }, [])

  // Leaving the send screen: return to the chat the tip came from, if any.
  const leaveSend = useCallback(() => {
    const back = sendReturn
    setSendTarget(null)
    setSendReturn(null)
    if (back && back.group) {
      setMessengerGroupTarget(back.group)
      setMessengerTarget(null)
      setCurrentView('messenger')
    } else if (back && back.thread) {
      setMessengerGroupTarget(null)
      setMessengerTarget(back.thread)
      setCurrentView('messenger')
    } else {
      setCurrentView('main')
    }
  }, [sendReturn])

  // Keep the envelope badge in sync with the messenger store.
  useEffect(() => {
    const update = () => setMessengerUnread(messengerStore.getTotalUnread())
    update()
    return messengerStore.subscribe(update)
  }, [])

  // Open the relevant chat when a message notification is clicked. The click is
  // handled by the service worker, which focuses this window and posts the
  // target here rather than navigating and losing the app's state.
  useEffect(() => {
    const openChat = ({ from, group }) => {
      if (group) {
        setMessengerGroupTarget(group)
        setMessengerTarget(null)
        setCurrentView('messenger')
      } else if (from) {
        openMessengerWith(from)
      }
    }
    const onThreadEvent = (e) => openChat({ from: e.detail })
    const onGroupEvent = (e) => openChat({ group: e.detail })
    const onSwMessage = (e) => {
      if (!e.data) return
      if (e.data.type === 'h173k-open-chat') openChat(e.data)
      else if (e.data.type === 'h173k-open-thread') openChat({ from: e.data.from })
    }
    window.addEventListener('h173k-open-thread', onThreadEvent)
    window.addEventListener('h173k-open-group', onGroupEvent)
    if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', onSwMessage)
    return () => {
      window.removeEventListener('h173k-open-thread', onThreadEvent)
      window.removeEventListener('h173k-open-group', onGroupEvent)
      if (navigator.serviceWorker) navigator.serviceWorker.removeEventListener('message', onSwMessage)
    }
  }, [openMessengerWith])
  
  // Check for referral code in URL on mount
  const [pendingReferral, setPendingReferral] = useState(() => getReferralFromURL())

  // Check for a P2P offer deep link in the URL on mount.
  // The link is split in two: a target we act on (non-iOS), and an iOS notice.
  // iOS can generate/share links but can't open them, so on iOS we explain why and
  // tell the user to open the marketplace and look in that currency's offers instead.
  const initialOfferLink = useMemo(() => getOfferLinkFromURL(), [])
  const isIOSDevice = useMemo(() => detectIOS(), [])
  const [pendingOfferLink, setPendingOfferLink] = useState(() => (initialOfferLink && !isIOSDevice ? initialOfferLink : null))

  // Strip the deep-link params from the address bar once, so refreshing won't re-trigger.
  useEffect(() => {
    if (initialOfferLink) clearOfferLinkFromURL()
  }, [initialOfferLink])

  // A group invitation link opens the messenger on the join screen. The link
  // carries the admin address and the group's rules, never the group address.
  const initialGroupInvite = useMemo(() => { try { return getGroupInviteFromURL() } catch { return null } }, [])
  const [pendingGroupInvite, setPendingGroupInvite] = useState(() => initialGroupInvite)
  const [messengerGroupTarget, setMessengerGroupTarget] = useState(null)

  useEffect(() => {
    if (initialGroupInvite) clearGroupInviteFromURL()
  }, [initialGroupInvite])

  useEffect(() => {
    if (pendingGroupInvite && hasWallet && isUnlocked && connection) {
      setMessengerTarget(null)
      setCurrentView('messenger')
    }
  }, [pendingGroupInvite, hasWallet, isUnlocked, connection])

  // Once the wallet is usable, open the P2P marketplace so the linked offer can load.
  // The offer itself is fetched + shown inside P2PMarketplace (via the deepLink prop).
  useEffect(() => {
    if (pendingOfferLink && hasWallet && isUnlocked && connection) {
      setCurrentView('p2p')
    }
  }, [pendingOfferLink, hasWallet, isUnlocked, connection])
  
  // Price is read only while the wallet is unlocked AND on screen (nothing shows it
  // otherwise) — no quota spent on the lock screen or in the background.
  const pageVisible = usePageVisible()
  const { price, toUSD } = useTokenPrice(connection, isUnlocked && pageVisible)
  
  // Store last known price for referral calculations
  useEffect(() => {
    if (price && price > 0) {
      storeLastKnownPrice(price)
    }
  }, [price])
  
  useEffect(() => {
    // Apply the saved auto-lock timeout before any unlock happens.
    sessionWallet.autoLockMinutes = getAutoLockSeconds() / 60
    const exists = walletExists()
    setHasWallet(exists)
    if (exists && sessionWallet.isUnlocked()) {
      setIsUnlocked(true)
      setPublicKey(sessionWallet.getPublicKey())
    }
    setLoading(false)
    setInitialized(true)
  }, [])
  
  // Lock immediately when the app leaves the screen (other app, home screen, screen
  // off, link opened in the browser). Coming back asks for the PIN / biometrics.
  // (can be switched off in Settings → Security; read at the moment the app is left)
  useEffect(() => installBackgroundLock(sessionWallet, document, window, () => Date.now(), getLockOnLeave), [])

  // …and whenever the app comes back to the screen, start at the very top.
  useEffect(() => installScrollResetOnReturn(), [])
  // The lock screen and the wallet after unlocking also always open at the top.
  useEffect(() => { scrollAppToTop() }, [isUnlocked])

  // Listen for session lock events (auto-lock after inactivity)
  useEffect(() => {
    const unsubscribe = sessionWallet.onLock(({ reason }) => {
      console.log(`🔒 Wallet locked (reason: ${reason})`)
      setIsUnlocked(false)
      setCurrentView('main') // Reset to main view when locked
    })
    return unsubscribe
  }, [])
  
  // RPC error state
  const [rpcError, setRpcError] = useState(null)
  
  // Balance refresh. ONE batched request reads h173k, SOL and USDT (was three calls).
  // `background` = the app is not on screen: balances are paused to save RPC quota, but
  // MESSAGES keep being scanned (notifications), and if "transaction notifications" are
  // on, the same single batched read still runs so incoming h173k is noticed.
  const fetchBalances = useCallback(async ({ background = false } = {}) => {
    if (!connection || !publicKey) return
    const wantBalances = !background || getTxNotificationsEnabled()
    let usdtRaw = null
    if (wantBalances) {
      try {
        const b = await fetchWalletBalances(connection, publicKey)
        const newBalance = Number(b.h173kRaw) / Math.pow(10, TOKEN_DECIMALS)
        // Notify on incoming h173k (balance increased since the last refresh).
        const prev = prevH173kRef.current
        if (prev !== null && newBalance > prev + 1e-9 && getTxNotificationsEnabled()) {
          const delta = newBalance - prev
          showAppNotification('Received h173k', '+' + formatH173K(delta, h173kDecimals) + ' h173k', { tag: 'h173k-tx' })
        }
        prevH173kRef.current = newBalance
        setBalance(newBalance)
        localStorage.setItem('h173k_cached_balance', newBalance.toString())
        const newSolBalance = b.lamports / LAMPORTS_PER_SOL
        setSolBalance(newSolBalance)
        localStorage.setItem('h173k_cached_sol_balance', newSolBalance.toString())
        usdtRaw = b.usdtRaw
        setRpcError(null)
      } catch (err) {
        // On network errors keep the previous balances; flag an exhausted / rejected key.
        if (err?.message && (err.message.includes('401') || err.message.includes('Unauthorized'))) {
          setRpcError('rpc_limit')
        }
        console.error('Balance fetch error:', err)
      }
    }

    // Scan for new encrypted messages — also while the app is in the background.
    try { await scanIncomingMessages(connection, publicKey) } catch (e) { /* non-fatal */ }

    // Convert any incoming USDT as part of an on-screen refresh (automatic or manual).
    // The USDT balance comes from the batched read above — no extra request.
    // Fire-and-forget so it never blocks showing the updated balances.
    if (!background && usdtRaw !== null) checkAndConvertUsdtRef.current?.(usdtRaw)
  }, [connection, publicKey, h173kDecimals])
  
  useEffect(() => {
    if (isUnlocked && publicKey) {
      fetchBalances()
      // Every 30s; while the app is hidden only messages (+ the h173k balance when
      // transaction notifications are on) are refreshed — see fetchBalances.
      const interval = setInterval(() => {
        fetchBalances({ background: document.visibilityState === 'hidden' })
      }, 30000)
      // Back on screen → full refresh right away (balances were paused in the background).
      const onVisible = () => { if (document.visibilityState === 'visible') fetchBalances() }
      document.addEventListener('visibilitychange', onVisible)
      return () => {
        clearInterval(interval)
        document.removeEventListener('visibilitychange', onVisible)
      }
    }
  }, [isUnlocked, publicKey, fetchBalances])



  // Cache the public address (not sensitive) so we can scan for message
  // notifications even on a cold start while the wallet is still locked.
  useEffect(() => {
    if (publicKey) {
      try { localStorage.setItem('h173k_cached_address', publicKey.toString()) } catch {}
    }
  }, [publicKey])

  // While LOCKED, run a lightweight scan that only detects new incoming messages
  // (no decryption) and fires a content-less "new message" notification.
  useEffect(() => {
    if (!hasWallet || isUnlocked || !connection) return
    const address = (publicKey && publicKey.toString()) ||
      (() => { try { return localStorage.getItem('h173k_cached_address') } catch { return null } })()
    if (!address) return
    const run = () => { scanLockedNotifications(connection, address).catch(() => {}) }
    run()
    const interval = setInterval(run, 30000)
    return () => clearInterval(interval)
  }, [hasWallet, isUnlocked, connection, publicKey])
  
  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type })
    setTimeout(() => setToast(null), 3000)
  }, [])

  // ===== Auto-convert incoming USDT into h173k =====
  // Any USDT that lands on this wallet is swapped, in full, into h173k on the
  // h173k-USDT CPMM pool — with no slippage limit (fill at any price). SOL needed for
  // the conversion's fees is sourced from h173k via withAutoSOL, so the wallet never
  // needs a SOL top-up to accept USDT.
  const usdtSwap = useUsdtSwap(connection, sessionWallet)
  const { withAutoSOL: withAutoSOLForUsdt } = useSwap(connection, sessionWallet)
  const { getUsdtBalanceRaw: getUsdtBalanceRawFn, convertAllUsdtToH173K: convertAllUsdtFn } = usdtSwap
  const convertingUsdtRef = useRef(false)
  // Once we've shown a conversion-failure toast (typically "not enough SOL"), stay silent
  // on subsequent refreshes so the user isn't spammed every cycle. Reset on success or
  // when there's no longer any USDT to convert, so a genuinely new situation warns again.
  const usdtConvertWarnedRef = useRef(false)

  const checkAndConvertUsdt = useCallback(async (prefetchedUsdtRaw) => {
    if (!connection || !publicKey || !sessionWallet.isUnlocked()) return
    if (convertingUsdtRef.current) return
    // Don't grab USDT that a "send as USDT" flow is holding mid-transfer.
    if (isSendAsUsdtInFlight()) return
    let usdtAmount = 0
    try {
      // Balance refresh passes the USDT read from its batched request (no extra call).
      const usdtRaw = typeof prefetchedUsdtRaw === 'bigint' ? prefetchedUsdtRaw : await getUsdtBalanceRawFn()
      usdtAmount = Number(usdtRaw) / Math.pow(10, USDT_DECIMALS)
    } catch { return }
    // Ignore dust that couldn't cover its own conversion fees. Nothing pending → clear the
    // silence flag so the next real arrival is announced fresh.
    if (usdtAmount < MIN_USDT_AUTO_CONVERT) { usdtConvertWarnedRef.current = false; return }

    convertingUsdtRef.current = true
    const wasSilenced = usdtConvertWarnedRef.current
    // Only announce "detected" when we're not already in a silenced (stuck) state.
    if (!wasSilenced) showToast(t('usdt.detected', { amount: formatNumber(usdtAmount, 2) }), 'info')
    try {
      // The conversion tx pays a swap priority fee; pass it as extraSOLNeeded so
      // withAutoSOL reserves matching h173k for the SOL top-up if the wallet is short.
      const { swapFeeSol } = getReplenishSettings()
      const result = await withAutoSOLForUsdt(
        () => convertAllUsdtFn(),
        (info) => {
          if (info.status === 'swapping') showToast(t('send.swappingH173kForSol'), 'info')
        },
        (swapFeeSol || 0.0001) + 0.000005
      )
      if (result && !result.skipped) {
        usdtConvertWarnedRef.current = false // success clears the silence flag
        showToast(t('usdt.converted', {
          usdt: formatNumber(result.usdtIn, 2),
          h: formatSmartNumber(result.h173kReceived),
        }), 'success')
        // Referral bonus (fixed 0.01 USDT worth of h173k), best-effort. No excludeAddress:
        // a conversion has no transfer recipient. payReferralBonusSafe verifies the user
        // actually holds the bonus amount, so give the just-received h173k a moment to be
        // visible on-chain first (on a fresh wallet the balance was 0 until this swap).
        try {
          const userAta = await getAssociatedTokenAddress(TOKEN_MINT, publicKey)
          setTimeout(() => {
            payReferralBonusSafe(connection, sessionWallet, userAta, price).catch(() => {})
          }, 2000)
        } catch { /* best-effort */ }
        fetchBalances()
      }
    } catch (err) {
      console.error('USDT auto-convert error:', err)
      const locked = err?.message?.includes('Wallet is locked')
      // Show the failure once, then silence repeats until the situation changes.
      if (!locked && !wasSilenced) {
        showToast(t('usdt.convertFailed', { msg: err.message }), 'error')
      }
      if (!locked) usdtConvertWarnedRef.current = true
    } finally {
      convertingUsdtRef.current = false
    }
  }, [connection, publicKey, getUsdtBalanceRawFn, convertAllUsdtFn, withAutoSOLForUsdt, showToast, t, fetchBalances, price])

  // Point the ref at the latest conversion routine (assigned during render so it's ready
  // before the first balance refresh fires). No separate timer — the conversion now runs
  // as part of every balance refresh, automatic or manual.
  checkAndConvertUsdtRef.current = checkAndConvertUsdt

  const handleWalletCreated = useCallback((pubKey) => {
    setHasWallet(true)
    setIsUnlocked(true)
    setPublicKey(pubKey)
  }, [])
  
  const handleUnlock = useCallback((pubKey) => {
    setIsUnlocked(true)
    setPublicKey(pubKey)
  }, [])
  
  const handleLock = useCallback(() => {
    sessionWallet.lock('manual')
    setIsUnlocked(false)
  }, [])
  
  if (loading || !initialized) return <LoadingScreen message={t('loading.wallet')} />
  // The app must not proceed until an RPC endpoint is configured.
  if (!isRpcConfigured()) return <OnboardingFlow onComplete={handleWalletCreated} showToast={showToast} pendingReferral={pendingReferral} onRpcChange={onRpcChange} />
  if (!hasWallet) return <OnboardingFlow onComplete={handleWalletCreated} showToast={showToast} pendingReferral={pendingReferral} onRpcChange={onRpcChange} />
  if (!isUnlocked) return <LockScreen onUnlock={handleUnlock} showToast={showToast} />
  
  return (
    <div className="wallet-app">
      {currentView === 'main' && (
        <MainView
          connection={connection} publicKey={publicKey} balance={balance} solBalance={solBalance}
          price={price} toUSD={toUSD}
          onSend={() => setCurrentView('send')}
          onReceive={() => setCurrentView('receive')}
          onHistory={() => setCurrentView('history')}
          onEscrow={() => setCurrentView('escrow')}
          onSettings={() => setCurrentView('settings')}
          onMessenger={() => { setMessengerTarget(null); setCurrentView('messenger') }}
          messengerUnread={messengerUnread}
          onRefresh={fetchBalances} onLock={handleLock}
          showToast={showToast}
          rpcError={rpcError}
          h173kDecimals={h173kDecimals}
        />
      )}
      
      {currentView === 'send' && (
        <SendView
          connection={connection} publicKey={publicKey} balance={balance}
          solBalance={solBalance} price={price} toUSD={toUSD}
          initialRecipient={sendTarget}
          onBack={leaveSend}
          showToast={showToast} onRefresh={fetchBalances}
        />
      )}
      
      {currentView === 'receive' && (
        <ReceiveView publicKey={publicKey} onBack={() => setCurrentView('main')} showToast={showToast} onWin={() => setCurrentView('lottery')} />
      )}

      {currentView === 'lottery' && (
        <LotteryView
          connection={connection} publicKey={publicKey}
          balance={balance} solBalance={solBalance}
          onBack={() => setCurrentView('receive')} showToast={showToast}
          onRefresh={fetchBalances} h173kDecimals={h173kDecimals}
        />
      )}

      {currentView === 'messenger' && (
        <MessengerView
          connection={connection} publicKey={publicKey}
          balance={balance}
          initialAddress={messengerTarget}
          initialInvite={pendingGroupInvite}
          initialGroup={messengerGroupTarget}
          onTip={openSendWith}
          onInviteConsumed={() => setPendingGroupInvite(null)}
          onBack={() => {
            setPendingGroupInvite(null)
            setMessengerGroupTarget(null)
            setCurrentView('main')
          }}
          showToast={showToast}
        />
      )}
      
      {currentView === 'history' && (
        <HistoryView connection={connection} publicKey={publicKey} onBack={() => setCurrentView('main')} h173kDecimals={h173kDecimals} />
      )}
      
      {currentView === 'escrow' && (
        <EscrowView 
          connection={connection} publicKey={publicKey} balance={balance}
          solBalance={solBalance} price={price} toUSD={toUSD}
          onBack={() => setCurrentView('main')} showToast={showToast} onRefresh={fetchBalances}
          h173kDecimals={h173kDecimals}
          onOpenP2P={() => setCurrentView('p2p')}
        />
      )}

      {currentView === 'p2p' && (
        <P2PMarketplace
          connection={connection} publicKey={publicKey} balance={balance}
          solBalance={solBalance} price={price} toUSD={toUSD}
          onBack={() => setCurrentView('escrow')} showToast={showToast}
          onOpenMessenger={openMessengerWith}
          deepLink={pendingOfferLink} onDeepLinkDone={() => setPendingOfferLink(null)}
        />
      )}
      
      {currentView === 'settings' && (
        <SettingsView
          connection={connection} publicKey={publicKey} solBalance={solBalance}
          onBack={() => setCurrentView('main')} showToast={showToast}
          onDeleteWallet={() => { 
            deleteWallet(); 
            clearReferrer(); // Clear referral data when wallet is deleted
            localStorage.removeItem('h173k_cached_balance');
            localStorage.removeItem('h173k_cached_sol_balance');
            localStorage.removeItem('h173k_cached_address');
            setHasWallet(false); 
            setIsUnlocked(false); 
            setPublicKey(null);
            setBalance(0);
            setSolBalance(0);
          }}
          onRpcChange={onRpcChange}
          onDecimalsChange={setH173kDecimals}
        />
      )}
      
      {toast && <div className={`toast toast-${toast.type}`}>{toast.message}</div>}
    </div>
  )
}

// ========== LOADING SCREEN ==========
function LoadingScreen({ message }) {
  return (
    <div className="loading-screen">
      <div className="loading-content">
        <div className="loading-logo"><img src="/logo.png" alt="h173k" className="logo-img large" /></div>
        <div className="loading-spinner" />
        <p className="loading-text">{message}</p>
      </div>
    </div>
  )
}

// ========== ONBOARDING FLOW ==========
function OnboardingFlow({ onComplete, showToast, pendingReferral, onRpcChange }) {
  const { t } = useTranslation()
  const [step, setStep] = useState(() => isRpcConfigured() ? 'welcome' : 'rpc')
  const [mnemonic, setMnemonic] = useState('')
  const [importMnemonic, setImportMnemonic] = useState('')
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [showMnemonic, setShowMnemonic] = useState(false)
  const [backupConfirmed, setBackupConfirmed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [rpcUrl, setRpcUrl] = useState(DEFAULT_RPC_ENDPOINT)
  const [validatingRpc, setValidatingRpc] = useState(false)
  
  const handleSaveRpc = useCallback(async () => {
    if (!rpcUrl.trim()) {
      setError(t('onboarding.errRpcRequired'))
      return
    }
    
    setValidatingRpc(true)
    setError('')
    
    try {
      const isValid = await validateRpcEndpoint(rpcUrl.trim())
      if (!isValid) {
        setError(t('onboarding.errRpcInvalid'))
        setValidatingRpc(false)
        return
      }
      
      saveRpcEndpoint(rpcUrl.trim())
      
      // Trigger connection refresh with new RPC
      if (onRpcChange) {
        onRpcChange()
      }
      
      setStep('welcome')
    } catch (err) {
      setError(t('onboarding.errRpcValidate', { msg: err.message }))
    } finally {
      setValidatingRpc(false)
    }
  }, [rpcUrl, onRpcChange, t])
  
  const handleCreateWallet = useCallback(() => {
    const newMnemonic = generateMnemonic()
    setMnemonic(newMnemonic)
    setStep('backup')
  }, [])
  
  const [previewAddress, setPreviewAddress] = useState('')
  
  const handleImport = useCallback(async () => {
    if (!validateMnemonic(importMnemonic)) {
      setError(t('onboarding.errInvalidPhrase'))
      return
    }
    const cleanMnemonic = importMnemonic.trim().toLowerCase()
    setMnemonic(cleanMnemonic)
    
    // Show preview of the wallet address - dynamic import to get deriveKeypairFromMnemonic
    try {
      const walletModule = await import('./crypto/wallet')
      const keypair = walletModule.deriveKeypairFromMnemonic(cleanMnemonic)
      setPreviewAddress(keypair.publicKey.toString())
      setStep('confirmImport')
    } catch (err) {
      setError(t('onboarding.errDerive', { msg: err.message }))
    }
  }, [importMnemonic, t])
  
  const handleSetupPin = useCallback(async () => {
    if (pin.length < 4) { setError(t('onboarding.errPinMin')); return }
    if (pin !== confirmPin) { setError(t('onboarding.errPinMismatch')); return }
    if (!/^\d+$/.test(pin)) { setError(t('onboarding.errPinDigits')); return }
    
    setLoading(true)
    setError('')
    
    try {
      const walletPassword = `${pin}_h173k_wallet_v1`
      storeEncryptedWallet(mnemonic, walletPassword)
      setupPIN(pin)
      sessionWallet.unlock(walletPassword)
      
      // Store referrer for both new and imported wallets
      if (pendingReferral) {
        const newWalletAddress = sessionWallet.getPublicKey().toString()
        // Don't store if referrer is the same as the new wallet
        if (pendingReferral !== newWalletAddress) {
          storeReferrer(pendingReferral)
          console.log('Referrer stored for wallet:', pendingReferral)
        }
      }
      
      onComplete(sessionWallet.getPublicKey())
    } catch (err) { setError(err.message) } 
    finally { setLoading(false) }
  }, [mnemonic, pin, confirmPin, onComplete, pendingReferral])
  
  return (
    <div className="onboarding">
      <div className="onboarding-container">
        
        {step === 'rpc' && (
          <div className="onboarding-step">
            <div className="onboarding-logo"><img src="/logo.png" alt="h173k" className="logo-img large" /></div>
            <h1 className="onboarding-title">{t('onboarding.rpcTitle')}</h1>
            <p className="onboarding-subtitle">{t('onboarding.rpcSubtitle')}</p>
            {error && <div className="error-message">{error}</div>}
            <div className="form-group">
              <label className="form-label">{t('onboarding.rpcUrlLabel')}</label>
              <input 
                type="text" 
                className="form-input" 
                placeholder={t('onboarding.rpcPlaceholder')} 
                value={rpcUrl} 
                onChange={(e) => { setRpcUrl(e.target.value); setError('') }}
              />
              <span className="form-hint">{t('onboarding.rpcHint')}</span>
            </div>
            <button 
              className="btn btn-primary btn-action" 
              onClick={handleSaveRpc} 
              disabled={validatingRpc || !rpcUrl.trim()}
            >
              {validatingRpc ? t('onboarding.validating') : t('common.continue')}
            </button>
          </div>
        )}
        
        {step === 'welcome' && (
          <div className="onboarding-step">
            <div className="onboarding-logo"><img src="/logo.png" alt="h173k" className="logo-img large" /></div>
            <h1 className="onboarding-title">{t('onboarding.welcomeTitle')}</h1>
            <p className="onboarding-subtitle">{t('onboarding.welcomeSubtitle')}</p>
            <div className="onboarding-actions">
              <button className="btn btn-primary btn-action" onClick={handleCreateWallet}>{t('onboarding.createWallet')}</button>
              <button className="btn" onClick={() => setStep('import')}>{t('onboarding.importWallet')}</button>
            </div>
          </div>
        )}
        
        {step === 'import' && (
          <div className="onboarding-step">
            <button className="back-btn" onClick={() => setStep('welcome')}><BackIcon size={16} /> {t('common.back')}</button>
            <h2 className="onboarding-title">{t('onboarding.importTitle')}</h2>
            <p className="onboarding-subtitle">{t('onboarding.importSubtitle')}</p>
            <div className="form-group">
              <textarea className="form-input mnemonic-input" placeholder={t('onboarding.importPlaceholder')} value={importMnemonic}
                onChange={(e) => { setImportMnemonic(e.target.value); setError('') }} rows={4} />
            </div>
            {error && <div className="error-message">{error}</div>}
            <button className="btn btn-primary btn-action" onClick={handleImport} disabled={!importMnemonic.trim()}>{t('common.continue')}</button>
          </div>
        )}
        
        {step === 'confirmImport' && (
          <div className="onboarding-step">
            <button className="back-btn" onClick={() => { setStep('import'); setPreviewAddress('') }}><BackIcon size={16} /> {t('common.back')}</button>
            <h2 className="onboarding-title">{t('onboarding.verifyTitle')}</h2>
            <p className="onboarding-subtitle">{t('onboarding.verifySubtitle')}</p>
            <div className="address-preview-card">
              <div className="address-preview-label">{t('onboarding.walletAddress')}</div>
              <div className="address-preview-value">{previewAddress}</div>
            </div>
            <p className="onboarding-hint">{t('onboarding.verifyHint')}</p>
            <button className="btn btn-primary btn-action" onClick={() => setStep('pin')}>{t('onboarding.yesContinue')}</button>
          </div>
        )}
        
        {step === 'backup' && (
          <div className="onboarding-step">
            <h2 className="onboarding-title">{t('onboarding.backupTitle')}</h2>
            <p className="onboarding-subtitle">{t('onboarding.backupSubtitle')}</p>
            <div className="mnemonic-display">
              {showMnemonic ? (
                <div className="mnemonic-words">
                  {mnemonic.split(' ').map((word, i) => (
                    <div key={i} className="mnemonic-word">
                      <span className="word-number">{i + 1}</span>
                      <span className="word-text">{word}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <button className="btn btn-reveal" onClick={() => setShowMnemonic(true)}>{t('onboarding.tapToReveal')}</button>
              )}
            </div>
            {showMnemonic && (
              <>
                <div className="backup-warning">
                  <span className="warning-icon">⚠️</span>
                  <p>{t('onboarding.backupWarning')}</p>
                </div>
                <label className="checkbox-label">
                  <input type="checkbox" checked={backupConfirmed} onChange={(e) => setBackupConfirmed(e.target.checked)} />
                  <span>{t('onboarding.backupConfirm')}</span>
                </label>
                <button className="btn btn-primary btn-action" onClick={() => setStep('pin')} disabled={!backupConfirmed}>{t('common.continue')}</button>
              </>
            )}
          </div>
        )}
        
        {step === 'pin' && (
          <div className="onboarding-step">
            <h2 className="onboarding-title">{t('onboarding.pinTitle')}</h2>
            <p className="onboarding-subtitle">{t('onboarding.pinSubtitle')}</p>
            <div className="form-group">
              <label className="form-label">{t('onboarding.pinCodeLabel')}</label>
              <input type="password" className="form-input pin-input" placeholder="••••••" value={pin}
                onChange={(e) => { setPin(e.target.value.replace(/\D/g, '').slice(0, 6)); setError('') }} inputMode="numeric" maxLength={6} />
            </div>
            <div className="form-group">
              <label className="form-label">{t('onboarding.confirmPinLabel')}</label>
              <input type="password" className="form-input pin-input" placeholder="••••••" value={confirmPin}
                onChange={(e) => { setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6)); setError('') }} inputMode="numeric" maxLength={6} />
            </div>
            {error && <div className="error-message">{error}</div>}
            <button className="btn btn-primary btn-action" onClick={handleSetupPin} disabled={loading || pin.length !== 6 || confirmPin.length !== 6}>
              {loading ? t('onboarding.creating') : t('onboarding.createWalletBtn')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// ========== LOCK SCREEN ==========
function LockScreen({ onUnlock, showToast }) {
  const { t } = useTranslation()
  const [pin, setPin] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [biometricAvailable, setBiometricAvailable] = useState(false)
  
  useEffect(() => {
    const check = async () => {
      const supported = await checkBiometricSupport()
      setBiometricAvailable(supported && isBiometricSetup())
    }
    check()
  }, [])
  
  const handlePinUnlock = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const lockout = isLockedOut()
      if (lockout && lockout.locked) {
        setError(t('lock.tooManyAttempts', { s: Math.ceil(lockout.remainingMs / 1000) }))
        return
      }
      verifyPIN(pin)
      const walletPassword = `${pin}_h173k_wallet_v1`
      sessionWallet.unlock(walletPassword)
      onUnlock(sessionWallet.getPublicKey())
    } catch (err) { setError(err.message); setPin('') }
    finally { setLoading(false) }
  }, [pin, onUnlock, t])
  
  const handleBiometricUnlock = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const password = await authenticateBiometric()
      sessionWallet.unlock(password)
      onUnlock(sessionWallet.getPublicKey())
    } catch { setError(t('lock.biometricFailed')) }
    finally { setLoading(false) }
  }, [onUnlock, t])
  
  // Try to unlock when PIN reaches 6 digits
  useEffect(() => {
    if (pin.length === 6 && !loading) {
      handlePinUnlock()
    }
  }, [pin, loading, handlePinUnlock])
  
  return (
    <div className="lock-screen">
      <div className="lock-content">
        <div className="lock-logo"><img src="/logo.png" alt="h173k" className="logo-img" /></div>
        <h2 className="lock-title">{t('lock.title')}</h2>
        <div className="pin-display">
          {[...Array(6)].map((_, i) => <div key={i} className={`pin-dot ${pin.length > i ? 'filled' : ''}`} />)}
        </div>
        {error && <div className="error-message">{error}</div>}
        <div className="pin-pad">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, null, 0, 'del'].map((key, i) => (
            <button key={i} className={`pin-key ${key === null ? 'empty' : ''} ${key === 'del' ? 'delete' : ''}`}
              onClick={() => {
                if (key === null) return
                if (key === 'del') setPin(p => p.slice(0, -1))
                else setPin(p => (p + key).slice(0, 6))
                setError('')
              }} disabled={loading || key === null}>
              {key === 'del' ? '⌫' : key}
            </button>
          ))}
        </div>
        {biometricAvailable && <button className="btn biometric-btn" onClick={handleBiometricUnlock} disabled={loading}><LockIcon /> {t('lock.useBiometric')}</button>}
      </div>
    </div>
  )
}

// ========== MAIN VIEW ==========
function MainView({ connection, publicKey, balance, solBalance, price, toUSD, onSend, onReceive, onHistory, onEscrow, onSettings, onMessenger, messengerUnread, onRefresh, onLock, showToast, rpcError, h173kDecimals }) {
  const { t } = useTranslation()
  const [refreshing, setRefreshing] = useState(false)
  const [showSolPrompt, setShowSolPrompt] = useState(false)
  const [solPromptDismissed, setSolPromptDismissed] = useState(false)
  const [showMADInfo, setShowMADInfo] = useState(false)
  const [showConvertModal, setShowConvertModal] = useState(false)
  const [convertAmount, setConvertAmount] = useState('')
  const [convertQuote, setConvertQuote] = useState(null)

  const usdValue = toUSD ? toUSD(balance) : null

  // Privacy mode: the eye next to the balance hides every amount on this screen
  // (balance, its USD value, staked amount, SOL). Remembered across restarts.
  const [privacy, setPrivacy] = useState(() => getPrivacyMode())
  const togglePrivacy = () => setPrivacy((p) => { savePrivacyMode(!p); return !p })
  const HIDDEN = '••••••'

  // Staked amount line under the balance. The contract is read ONLY when this screen
  // opens and on a manual refresh (pull-down / refresh button) — never on the 30s
  // balance timer, never in the background, and never via a transaction.
  const [stakedRaw, setStakedRaw] = useState(null)
  const loadStakedLine = useCallback(async () => {
    if (!connection || !publicKey) return
    try {
      const s = await fetchStakingState(connection, publicKey)
      const v = s.available ? positionSummary(s.pool, s.user).value : 0n
      setStakedRaw(v > 0n ? v : null)
    } catch { /* keep the last known value; the line is informational */ }
  }, [connection, publicKey])
  useEffect(() => { loadStakedLine() }, [loadStakedLine])
  const stakedNum = stakedRaw !== null ? rawToNumber(stakedRaw, TOKEN_DECIMALS) : null
  const stakedUsd = stakedNum !== null && toUSD ? toUSD(stakedNum) : null
  
  const { 
    convertSOLtoH173K, 
    getSwapQuoteSOLtoH173K,
    calculateSwapForSOL,
    executeSwap,
    loading: swapLoading, 
    MIN_SOL_FOR_SWAP 
  } = useSwap(connection, sessionWallet)
  
  // Pull to refresh state
  const mainViewRef = useRef(null)
  const touchStartY = useRef(0)
  const isPulling = useRef(false)
  const [pullProgress, setPullProgress] = useState(0)
  
  // Determine if SOL warning should be shown
  // Only show if not enough SOL for swap even with h173k
  const { swapFeeSol: _swapFeeSol, replenishTo: solReplenishTo } = getReplenishSettings()
  const swapTxFloor = _swapFeeSol + 0.000005  // absolute minimum to initiate any swap
  const needsDeposit = solBalance < swapTxFloor
  const lowSOL = solBalance < MIN_SOL_BALANCE && solBalance >= swapTxFloor
  
  // Show SOL prompt if SOL is very low (can't even do a swap) and not dismissed
  useEffect(() => {
    if (solBalance >= swapTxFloor) {
      // Have enough SOL for swaps - close prompt
      setShowSolPrompt(false)
    } else if (solBalance < swapTxFloor && !solPromptDismissed) {
      setShowSolPrompt(true)
    }
  }, [solBalance, solPromptDismissed])
  
  const handleRefresh = async () => {
    setRefreshing(true)
    await Promise.all([onRefresh(), loadStakedLine()])
    setTimeout(() => setRefreshing(false), 500)
  }
  
  const handleCheckDeposit = async () => {
    setRefreshing(true)
    await Promise.all([onRefresh(), loadStakedLine()])
    setTimeout(() => setRefreshing(false), 500)
  }
  
  const handleDismissSolPrompt = () => {
    setSolPromptDismissed(true)
    setShowSolPrompt(false)
  }
  
  // Emergency swap h173k -> 0.003 SOL
  const [emergencySwapping, setEmergencySwapping] = useState(false)
  
  const handleEmergencySwap = async () => {
    if (balance <= 0) {
      showToast(t('main.noH173kToSwap'), 'error')
      return
    }
    
    setEmergencySwapping(true)
    try {
      const targetSOL = solReplenishTo  // use user-configured replenish target
      const { h173kNeeded, quote } = await calculateSwapForSOL(targetSOL)
      
      if (h173kNeeded > balance) {
        showToast(t('main.needH173k', { needed: h173kNeeded.toFixed(2), have: balance.toFixed(2) }), 'error')
        return
      }
      
      const result = await executeSwap(quote, 'H173KtoSOL')
      showToast(t('main.swappedForSol', { h: result.inputAmount.toFixed(2), s: result.outputAmount.toFixed(4) }), 'success')
      onRefresh()
    } catch (err) {
      showToast(t('main.swapFailed', { msg: err.message }), 'error')
    } finally {
      setEmergencySwapping(false)
    }
  }
  
  // SOL to h173k conversion
  const { replenishTo, swapFeeSol } = getReplenishSettings()
  const WSOL_ATA_RENT = 0.00204 // 2039280 lamports — rent-exempt deposit for a token account
  // Solana system accounts must stay above rent-exempt minimum (890880 lamports ≈ 0.00089 SOL).
  const SOL_ACCOUNT_RENT_EXEMPT = 0.00089088
  const effectiveThreshold = SOL_ACCOUNT_RENT_EXEMPT
  // Cost of this conversion (WSOL ATA is always closed after swap, so rent is always needed).
  const CONVERT_ATA_OVERHEAD = WSOL_ATA_RENT + swapFeeSol + 0.000005
  // Reserve enough SOL for the *next* swap (replenish: h173k→SOL) so it's always executable.
  // That swap creates a fresh WSOL ATA for output: full rent + fees required.
  const NEXT_SWAP_RESERVE = WSOL_ATA_RENT + swapFeeSol + 0.000005
  // On a fresh wallet the h173k OUTPUT ATA doesn't exist yet and this conversion must
  // create it (permanent rent, not reclaimed). A zero h173k balance is a reliable proxy
  // for "no ATA" — you cannot hold h173k without one. Reserve its rent so the conversion
  // can't run short and fail on-chain (AccountNotInitialized would otherwise become an
  // insufficient-lamports failure once we add the ATA-creation instruction).
  const H173K_OUTPUT_ATA_RENT = balance === 0 ? WSOL_ATA_RENT : 0
  const maxConvertableSOL = Math.floor(Math.max(0, solBalance - effectiveThreshold - CONVERT_ATA_OVERHEAD - NEXT_SWAP_RESERVE - H173K_OUTPUT_ATA_RENT) * 10000) / 10000
  
  const handleConvertAmountChange = async (value) => {
    // Clamp to the max convertible amount so the input can never be set to a value that
    // would leave SOL below the reserved minimum (which the app would refuse anyway).
    const num = parseFloat(value)
    if (!isNaN(num) && num > maxConvertableSOL) {
      value = String(maxConvertableSOL)
    }
    setConvertAmount(value)
    setConvertQuote(null)
    
    const numAmount = parseFloat(value)
    if (numAmount > 0 && numAmount <= maxConvertableSOL) {
      try {
        const quote = await getSwapQuoteSOLtoH173K(numAmount)
        setConvertQuote(quote)
      } catch (err) {
        console.error('Quote error:', err)
      }
    }
  }

  const convertAmountNum = parseFloat(convertAmount)
  const convertAmountOverLimit = convertAmountNum > 0 && convertAmountNum > maxConvertableSOL
  
  // Max price impact (slippage) allowed for a single SOL→h173k conversion.
  const MAX_CONVERT_SLIPPAGE_PCT = 0.5
  
  const handleConvert = async () => {
    const numAmount = parseFloat(convertAmount)
    if (!numAmount || numAmount <= 0) {
      showToast(t('main.enterValidAmount'), 'error')
      return
    }
    if (numAmount > maxConvertableSOL) {
      showToast(t('main.amountExceedsSol'), 'error')
      return
    }
    
    try {
      // Cap the converted SOL so this single conversion stays within MAX_CONVERT_SLIPPAGE_PCT.
      // priceImpact scales linearly with input size, so the largest amount that hits the target
      // is numAmount * (target / priceImpact). Floored to 4 decimals (matching SOL input
      // granularity), which can only lower the impact further, keeping it at or below the limit.
      let amountToConvert = numAmount
      const limitQuote = await getSwapQuoteSOLtoH173K(numAmount)
      if (limitQuote.priceImpact > MAX_CONVERT_SLIPPAGE_PCT) {
        amountToConvert = Math.floor(numAmount * (MAX_CONVERT_SLIPPAGE_PCT / limitQuote.priceImpact) * 10000) / 10000
      }
      if (!(amountToConvert > 0)) {
        showToast(t('main.enterValidAmount'), 'error')
        return
      }
      
      const result = await convertSOLtoH173K(amountToConvert)
      showToast(t('main.convertedToH173k', { sol: amountToConvert, h: formatSmartNumber(result.h173kReceived) }), 'success')
      // Referral bonus (fixed 0.01 USDT worth of h173k), best-effort. No excludeAddress:
      // a conversion has no transfer recipient. payReferralBonusSafe verifies the user
      // actually holds the bonus amount, so give the just-received h173k a moment to be
      // visible on-chain first (on a fresh wallet the balance was 0 until this swap) —
      // otherwise the bonus would be skipped exactly when a referred user converts.
      try {
        const userAta = await getAssociatedTokenAddress(TOKEN_MINT, publicKey)
        setTimeout(() => {
          payReferralBonusSafe(connection, sessionWallet, userAta, price).catch(() => {})
        }, 2000)
      } catch { /* best-effort */ }
      setShowConvertModal(false)
      setConvertAmount('')
      setConvertQuote(null)
      onRefresh()
    } catch (err) {
      // Check if wallet session expired
      if (err.message.includes('Wallet is locked') || !sessionWallet.isUnlocked()) {
        showToast(t('common.sessionExpired'), 'error')
      } else {
        showToast(t('main.conversionFailed', { msg: err.message }), 'error')
      }
    }
  }
  
  // Touch handlers for pull to refresh
  const handleTouchStart = useCallback((e) => {
    if (mainViewRef.current?.scrollTop === 0 || window.scrollY === 0) {
      touchStartY.current = e.touches[0].clientY
      isPulling.current = true
    }
  }, [])
  
  const handleTouchMove = useCallback((e) => {
    if (!isPulling.current || refreshing) return
    const diff = e.touches[0].clientY - touchStartY.current
    if (diff > 0 && diff < 150) {
      setPullProgress(Math.min(diff / 100, 1))
    }
    if (diff > 100 && !refreshing) {
      handleRefresh()
      isPulling.current = false
      setPullProgress(0)
    }
  }, [refreshing])
  
  const handleTouchEnd = useCallback(() => {
    isPulling.current = false
    setPullProgress(0)
  }, [])
  
  // SOL Deposit Prompt Modal - only show when can't even do swaps
  if (showSolPrompt) {
    const { swapFeeSol: _swapFeeFloor } = getReplenishSettings()
    // If we have enough SOL for the priority fee but no h173k to auto-replenish → h173k problem, not SOL
    const isH173KProblem = solBalance >= _swapFeeFloor && balance === 0

    return (
      <div className="main-view">
        <div className="sol-prompt-overlay">
          <div className="sol-prompt-card">
            {isH173KProblem ? (
              <>
                <div className="sol-prompt-icon">🪙</div>
                <h2>{t('main.addH173kTitle')}</h2>
                <p>{t('main.addH173kDesc')}</p>

                <div className="sol-prompt-info">
                  <div className="sol-prompt-row">
                    <span>{t('main.currentSol')}</span>
                    <span className="sol-amount">{formatNumber(solBalance, 4)} SOL</span>
                  </div>
                  <div className="sol-prompt-row">
                    <span>{t('main.h173kBalance')}</span>
                    <span className="sol-amount">0 h173k</span>
                  </div>
                </div>

                <div className="sol-prompt-address">
                  <div className="sol-prompt-label">{t('main.receiveH173kAt')}</div>
                  <QRCodeGenerator data={publicKey.toString()} size={180} />
                  <div className="address-display" onClick={() => copyToClipboard(publicKey.toString())}>
                    <span className="address-text">{publicKey.toString()}</span>
                    <span className="copy-icon"><CopyIcon /></span>
                  </div>
                </div>

                <p className="sol-prompt-note">
                  {t('main.addH173kNote')}
                </p>
              </>
            ) : (
              <>
                <div className="sol-prompt-icon">⚡</div>
                <h2>{t('main.depositSolTitle')}</h2>
                <p>{t('main.depositSolDesc')}</p>
                
                <div className="sol-prompt-info">
                  <div className="sol-prompt-row">
                    <span>{t('main.recommended')}</span>
                    <span className="sol-amount">0.01 - 0.05 SOL</span>
                  </div>
                  <div className="sol-prompt-row">
                    <span>{t('main.approxCost')}</span>
                    <span className="sol-amount">~$2 - $10</span>
                  </div>
                </div>
                
                <div className="sol-prompt-address">
                  <div className="sol-prompt-label">{t('main.sendSolAt')}</div>
                  <QRCodeGenerator data={publicKey.toString()} size={180} />
                  <div className="address-display" onClick={() => copyToClipboard(publicKey.toString())}>
                    <span className="address-text">{publicKey.toString()}</span>
                    <span className="copy-icon"><CopyIcon /></span>
                  </div>
                </div>
                
                <p className="sol-prompt-note">
                  {t('main.depositSolNote')}
                </p>
              </>
            )}
            
            <div className="sol-prompt-actions">
              <button className="btn btn-primary btn-action" onClick={handleCheckDeposit} disabled={refreshing}>
                {refreshing ? t('main.checking') : isH173KProblem ? t('main.addedH173k') : t('main.depositedSol')}
              </button>
              {!isH173KProblem && balance > 0 && (
                <button 
                  className="btn btn-action" 
                  onClick={handleEmergencySwap} 
                  disabled={emergencySwapping || swapLoading}
                  style={{ backgroundColor: '#f59e0b', borderColor: '#f59e0b' }}
                >
                  {emergencySwapping ? t('main.swapping') : t('main.swapForSol', { n: solReplenishTo })}
                </button>
              )}
              <button className="btn" onClick={handleDismissSolPrompt}>
                {t('main.skipForNow')}
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }
  
  // SOL to h173k Convert Modal
  if (showConvertModal) {
    return (
      <div className="main-view">
        <div className="sol-prompt-overlay">
          <div className="sol-prompt-card convert-modal">
            <h2>{t('main.convertTitle')}</h2>
            <p>{t('main.convertDesc')}</p>
            
            <div className="form-group">
              <div style={{display:'flex', justifyContent:'space-between', alignItems:'center'}}>
                <label className="form-label" style={{margin:0}}>{t('main.amountSol')}</label>
                <button
                  className="btn"
                  style={{fontSize:'0.7rem', padding:'2px 8px', height:'auto', marginBottom:'6px'}}
                  onClick={() => handleConvertAmountChange(String(maxConvertableSOL))}
                >MAX</button>
              </div>
              <input
                type="text" inputMode="decimal" autoComplete="off" onKeyDown={blockNonDecimalKeys}
                className={`form-input${convertAmountOverLimit ? ' input-error' : ''}`}
                placeholder="0.00"
                value={convertAmount}
                onChange={(e) => handleConvertAmountChange(normalizeDecimalInput(e.target.value))}
              />
              {convertAmountOverLimit
                ? <div className="input-hint" style={{color:'var(--error, #e05)'}}>
                    {t('main.exceedsMax', { n: formatNumber(maxConvertableSOL, 4) })}
                  </div>
                : <div className="input-hint">
                    {t('main.maxReserved', { max: formatNumber(maxConvertableSOL, 4), reserved: formatNumber(effectiveThreshold + CONVERT_ATA_OVERHEAD + NEXT_SWAP_RESERVE, 4) })}

                  </div>
              }
            </div>
            
            {convertQuote && (
              <div className="convert-quote">
                <div className="convert-quote-row">
                  <span>{t('main.youllReceive')}</span>
                  <span className="convert-quote-amount">~{formatSmartNumber(convertQuote.outputAmount)} h173k</span>
                </div>
                {convertQuote.priceImpact > 1 && (
                  <div className="convert-quote-warning">
                    {t('main.priceImpact', { n: convertQuote.priceImpact.toFixed(2) })}
                  </div>
                )}
              </div>
            )}
            
            <div className="sol-prompt-actions">
              <button 
                className="btn btn-primary btn-action" 
                onClick={handleConvert} 
                disabled={swapLoading || !convertQuote || parseFloat(convertAmount) <= 0 || convertAmountOverLimit}
              >
                {swapLoading ? t('main.converting') : t('main.convert')}
              </button>
              <button className="btn" onClick={() => { setShowConvertModal(false); setConvertAmount(''); setConvertQuote(null) }}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }
  
  return (
    <div 
      className="main-view"
      ref={mainViewRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Pull to refresh indicator */}
      {(pullProgress > 0 || refreshing) && (
        <div className="pull-refresh-indicator" style={{ opacity: refreshing ? 1 : pullProgress }}>
          {!refreshing && <RefreshIcon size={24} />}
          <span>{refreshing ? t('main.refreshing') : (pullProgress >= 1 ? t('main.releaseToRefresh') : t('main.pullToRefresh'))}</span>
        </div>
      )}
      
      {/* RPC Error Banner */}
      {rpcError === 'rpc_limit' && (
        <div className="rpc-error-banner" onClick={onSettings}>
          <div className="rpc-error-icon">⚠️</div>
          <div className="rpc-error-content">
            <div className="rpc-error-title">{t('main.rpcLimitTitle')}</div>
            <div className="rpc-error-message">{t('main.rpcLimitMsg')}</div>
          </div>
          <div className="rpc-error-arrow"><ChevronRightIcon /></div>
        </div>
      )}
      
      <div className="main-header">
        <button className="icon-btn" onClick={onSettings}><SettingsIcon /></button>
        <div className="header-address" onClick={() => copyToClipboard(publicKey.toString())}>{shortenAddress(publicKey.toString())}</div>
        <div className="main-header-right">
          <button className="icon-btn messenger-icon-btn" onClick={onMessenger} title={t('main.messenger')}>
            <EnvelopeIcon />
            {messengerUnread > 0 && (
              <span className="messenger-badge">{messengerUnread > 99 ? '99+' : messengerUnread}</span>
            )}
          </button>
          <button className="icon-btn" onClick={onLock}><LockIcon /></button>
        </div>
      </div>
      
      {/* Logo */}
      <div className="main-logo">
        <img src="/logo.png" alt="h173k" className="logo-img" />
      </div>
      
      <div className="balance-card">
        <div className="balance-label">{t('main.balance')}</div>
        <div className="balance-amount">
          {privacy ? <span className="balance-hidden">{HIDDEN}</span> : formatH173K(balance, h173kDecimals)} <span className="balance-symbol">h173k</span>
          <button
            type="button"
            className="privacy-toggle"
            onClick={togglePrivacy}
            aria-pressed={privacy}
            aria-label={privacy ? t('main.showBalances') : t('main.hideBalances')}
            title={privacy ? t('main.showBalances') : t('main.hideBalances')}
          >{privacy ? <EyeOffIcon size={20} /> : <EyeIcon size={20} />}</button>
        </div>
        {usdValue !== null && (
          <div className="balance-usd">
            {privacy ? `$${HIDDEN}` : formatUSD(usdValue)}
            {price > 0 && (
              <span className="balance-price">
                <span className="balance-price-sep">·</span>1 h173k = {price < 1 ? `$${formatSmartNumber(price, 2, 6)}` : formatUSD(price)}
              </span>
            )}
          </div>
        )}
        {stakedRaw !== null && (
          <div className="balance-staked">
            {t('main.staked')}: {privacy ? HIDDEN : formatRawExact(stakedRaw, TOKEN_DECIMALS)} h173k
            {stakedUsd !== null && (
              <span className="balance-price"><span className="balance-price-sep">·</span>≈ {privacy ? `$${HIDDEN}` : formatUSD(stakedUsd)}</span>
            )}
          </div>
        )}
        <div className="balance-sol-row">
          <span className="balance-sol">{privacy ? HIDDEN : formatNumber(solBalance, 4)} SOL</span>
          {maxConvertableSOL > 0 && (
            <button className="convert-sol-btn" onClick={() => setShowConvertModal(true)}>
              {t('main.convert')}
            </button>
          )}
        </div>
        <button className={`refresh-btn ${refreshing ? 'refreshing' : ''}`} onClick={handleRefresh} disabled={refreshing}><RefreshIcon size={18} /></button>
        {needsDeposit && (
          <div className="sol-warning critical" onClick={() => setShowSolPrompt(true)}>
            {t('main.lowSol')}
          </div>
        )}
      </div>
      
      <div className="action-row">
        <button className="action-btn" onClick={onSend} disabled={needsDeposit}>
          <div className="action-icon"><SendIcon size={24} /></div><span>{t('main.send')}</span>
        </button>
        <button className="action-btn" onClick={onReceive}>
          <div className="action-icon"><ReceiveIcon size={24} /></div><span>{t('main.receive')}</span>
        </button>
        <div className="action-btn-wrapper">
          <button className="action-btn" onClick={onEscrow} disabled={needsDeposit}>
            <div className="action-icon mad-icon"><EscrowIcon size={24} /></div>
            <span className="mad-label">MAD</span>
          </button>
          <button className="mad-info-btn" onClick={() => setShowMADInfo(true)}>?</button>
        </div>
      </div>
      
      {showMADInfo && (
        <div className="mad-info-overlay" onClick={() => setShowMADInfo(false)}>
          <div className="mad-info-card" onClick={(e) => e.stopPropagation()}>
            <h3>{t('main.madInfoTitle')}</h3>
            <p><strong>{t('main.madStrong')}</strong> {t('main.madInfoP1')}</p>
            <p>{t('main.madInfoP2pre')} <em>{t('main.madInfoP2em')}</em> {t('main.madInfoP2post')}</p>
            <p>{t('main.madInfoP3')}</p>
            <button className="btn" onClick={() => setShowMADInfo(false)}>{t('main.gotIt')}</button>
          </div>
        </div>
      )}
      
      <button className="action-btn-secondary" onClick={onHistory}>
        <HistoryIcon size={18} /><span>{t('main.transactionHistory')}</span>
      </button>
    </div>
  )
}

// Price impact is compared at the same 2-decimal precision it is displayed at, so a
// withdrawal can never be rejected with a message that reads "1.00% exceeds 1.00%".
// The tolerance this introduces (< 0.005 percentage points) is immaterial next to
// normal pool movement.
const roundPct = (n) => Math.round(n * 100) / 100
const showPct = (n) => roundPct(n).toFixed(2)

/**
 * SOL a normal (non-USDT) send will spend on top of the network fee:
 * the recipient's token ATA rent (when it must be created) plus the sponsor top-up.
 *
 * Single source of truth for both the live MAX/reserve preview and validateAndProceed,
 * so the number shown can never drift from the number enforced.
 */
async function estimateSendExtraSOL(connection, recipientStr, sponsorEnabled) {
  const WSOL_ATA_RENT_SP   = 0.00204
  const SOL_RENT_EXEMPT_SP = 0.00089088
  const TX_BASE_FEE_SP     = 0.000005
  const { swapFeeSol: recipientSwapFee } = getReplenishSettings()
  const SWAP_FEE_SP = recipientSwapFee || 0.0001

  let recipientPk = null
  try { recipientPk = new PublicKey(recipientStr) } catch { return { sponsorAmt: 0, recipientAtaRent: 0, extraSOL: 0 } }

  // Recipient token ATA needs creating → rent is paid by the sender.
  let recipientAtaRent = 0
  try {
    const recipientTokenAccountCheck = await getAssociatedTokenAddress(TOKEN_MINT, recipientPk)
    await getAccount(connection, recipientTokenAccountCheck)
  } catch {
    recipientAtaRent = WSOL_ATA_RENT_SP
  }

  // Sponsor top-up: only the shortfall against the threshold, never a flat amount.
  let sponsorAmt = 0
  if (sponsorEnabled) {
    try {
      const REQUIRED_SOL = SOL_RENT_EXEMPT_SP
        + (WSOL_ATA_RENT_SP + SWAP_FEE_SP + TX_BASE_FEE_SP)
        + (WSOL_ATA_RENT_SP + SWAP_FEE_SP + TX_BASE_FEE_SP)
      const recipientLamports = await connection.getBalance(recipientPk)
      sponsorAmt = Math.max(0, REQUIRED_SOL - recipientLamports / LAMPORTS_PER_SOL)
    } catch { /* leave at 0 */ }
  }

  return { sponsorAmt, recipientAtaRent, extraSOL: sponsorAmt + recipientAtaRent }
}

// ========== SEND VIEW ==========
function SendView({ connection, publicKey, balance, solBalance, price, toUSD, onBack, showToast, onRefresh, initialRecipient }) {
  const { t } = useTranslation()
  // Prefilled when arriving from a messenger tip. Nothing else is pre-set: the
  // amount, the confirmation step and all validation behave as usual.
  const [recipient, setRecipient] = useState(initialRecipient || '')
  const [amount, setAmount] = useState('')
  const [loading, setLoading] = useState(false)
  const [showScanner, setShowScanner] = useState(false)
  const [confirmStep, setConfirmStep] = useState(false)
  const [txSignature, setTxSignature] = useState(null)
  const [sponsorAmtState, setSponsorAmtState] = useState(0) // pre-calculated in validateAndProceed
  const [extraSOLNeeded, setExtraSOLNeeded] = useState(0)   // sponsor + recipient ATA rent

  // "Send as USDT": the entered h173k amount is converted to USDT (no slippage limit)
  // and the resulting USDT is transferred to the recipient.
  const [sendAsUsdt, setSendAsUsdt] = useState(false)

  // One-off SOL sponsoring for this single send.
  // Only offered when the global "Sponsor accounts" setting is OFF — when it is on,
  // every send already tops the recipient up, so a per-send switch would be
  // meaningless. Read once per mount, like the rest of the settings-derived state.
  const [globalSponsor] = useState(() => getSponsorAccounts())
  const [sponsorOnce, setSponsorOnce] = useState(false)
  // Effective sponsoring for THIS send: the global setting, or the one-off opt-in.
  // Both are off on "Send as USDT" — that path returns before the sponsor transfer is
  // ever added, so any sponsor amount would be shown on the confirm screen and
  // factored into the SOL replenish target without ever being sent.
  const sponsorThisSend = !sendAsUsdt && (globalSponsor || sponsorOnce)
  const [usdtQuote, setUsdtQuote] = useState(null)          // { outputAmount, priceImpact }
  const [usdtFeeReserveH173K, setUsdtFeeReserveH173K] = useState(0) // h173k reserved for SOL fees
  // h173k reserved on the NORMAL send path to buy the SOL this send will spend
  // (recipient ATA rent + sponsor top-up). Mirrors usdtFeeReserveH173K.
  const [sendFeeReserveH173K, setSendFeeReserveH173K] = useState(0)
  const [sentToken, setSentToken] = useState('h173k')      // token label for the success screen
  const [sentUsdtAmount, setSentUsdtAmount] = useState(0)  // USDT actually sent (success screen)

  // Price-impact ceiling for USDT withdrawals (Settings → "USDT withdrawals").
  // Read once per mount for the live preview; validateAndProceed re-reads it right
  // before sending so a change made in Settings always takes effect immediately.
  const [impactGuard, setImpactGuard] = useState(() => getUsdtPriceImpactGuard())
  useEffect(() => { setImpactGuard(getUsdtPriceImpactGuard()) }, [sendAsUsdt])

  // Does the currently quoted withdrawal breach the configured ceiling?
  const impactExceeded = !!(
    sendAsUsdt && impactGuard.enabled && usdtQuote &&
    (parseFloat(amount) || 0) > 0 &&
    roundPct(usdtQuote.priceImpact) > roundPct(impactGuard.maxPct)
  )

  const { withAutoSOL, estimateAutoSOLCostH173K, loading: swapLoading } = useSwap(connection, sessionWallet)
  const usdtSwap = useUsdtSwap(connection, sessionWallet)
  const { getQuote: getUsdtQuote, estimateSendAsUsdtSOL } = usdtSwap
  const usdValue = toUSD && amount ? toUSD(parseFloat(amount) || 0) : null

  // ===== STAKING =====
  // Contract data is read ONLY: once when this screen opens, on the refresh button,
  // and right before an action the user confirmed. No polling, and no transaction is
  // ever sent just to read values (pending bonuses are simulated locally).
  const [stakeState, setStakeState] = useState(null)       // fetchStakingState() result
  const [stakeLoading, setStakeLoading] = useState(false)
  const [stakeLoadFailed, setStakeLoadFailed] = useState(false)
  const [stakeMode, setStakeMode] = useState(null)         // null | 'stake' | 'add' | 'unstake'
  const [bonusCode, setBonusCode] = useState('')
  const [stakeFeeReserveH173K, setStakeFeeReserveH173K] = useState(0)
  const [stakeConfirm, setStakeConfirm] = useState(null)   // pending action shown on the confirm screen
  const [stakeDone, setStakeDone] = useState(null)         // { action, amount, sig }
  const [stakeBusy, setStakeBusy] = useState(false)        // preparing an action (fresh read)
  // Staking panel expanded/collapsed — remembered, so it opens the way it was left.
  const [stakePanelOpen, setStakePanelOpen] = useState(() => getStakingPanelOpen())
  const toggleStakePanel = () => setStakePanelOpen((o) => { saveStakingPanelOpen(!o); return !o })

  const loadStaking = useCallback(async () => {
    if (!connection || !publicKey) return null
    setStakeLoading(true)
    try {
      const s = await fetchStakingState(connection, publicKey)
      setStakeState(s)
      setStakeLoadFailed(false)
      return s
    } catch (e) {
      console.error('Staking read failed:', e)
      setStakeLoadFailed(true)
      return null
    } finally {
      setStakeLoading(false)
    }
  }, [connection, publicKey])

  // One read when the Send screen opens (needed to know Stake vs Unstake and to show APY).
  useEffect(() => { loadStaking() }, [loadStaking])

  const stakingAvailable = !!stakeState?.available
  const stakingAllowed = stakingAvailable && !stakeState.isAdmin
  const stakeSummary = useMemo(
    () => (stakingAvailable ? positionSummary(stakeState.pool, stakeState.user) : null),
    [stakingAvailable, stakeState]
  )
  const apyInfo = useMemo(() => (stakingAvailable ? computeApy(stakeState.pool) : null), [stakingAvailable, stakeState])
  const isStaker = !!stakeSummary && stakeSummary.shares > 0n
  // Bonus code field: first stake always; Add stake only once the previous bonus has
  // ended (cap reached or never had one) — the contract allows one active bonus at a time.
  const bonusCodeEnabled = stakeMode === 'stake' || (stakeMode === 'add' && !!stakeSummary && !stakeSummary.bonusActive)
  const rawNum = (raw) => rawToNumber(raw, TOKEN_DECIMALS)
  // Staking amounts are shown exactly (all 9 decimals that matter), never rounded to the
  // display setting — otherwise the panel and the MAX value would disagree.
  const fmtRaw = (raw) => formatRawExact(raw ?? 0n, TOKEN_DECIMALS)
  // Dimmed USD line under staking amounts (current price; hidden while it is unknown).
  const usdOfRaw = (raw) => {
    if (!toUSD) return null
    const v = toUSD(rawNum(raw ?? 0n))
    return typeof v === 'number' && Number.isFinite(v) ? v : null
  }
  const fmtUsdSmall = (usd) => (usd > 0 && usd < 0.01 ? '< $0.01' : formatUSD(usd))
  const stakeAmountCell = (raw, cls) => {
    const usd = usdOfRaw(raw)
    return (
      <div className="staking-val">
        <div className={cls}>{fmtRaw(raw)} h173k</div>
        {usd !== null && <div className="staking-usd">≈ {fmtUsdSmall(usd)}</div>}
      </div>
    )
  }
  const fmtPct = (x) => formatNumber(x * 100, 2)

  // A mode that no longer fits the position (e.g. after a refresh) is cleared.
  useEffect(() => {
    if (stakeMode === 'stake' && isStaker) setStakeMode(null)
    if ((stakeMode === 'add' || stakeMode === 'unstake') && !isStaker) setStakeMode(null)
  }, [stakeMode, isStaker])

  const toggleStakeMode = (mode, checked) => {
    setStakeMode(checked ? mode : null)
    if (checked) {
      // Staking checkboxes switch the other send options off.
      setSendAsUsdt(false)
      setSponsorOnce(false)
    }
  }

  // Amount field: never negative (no '-', '+', exponent — also when pasted). In Unstake
  // mode it cannot exceed the staked value: anything above is clamped to the exact value,
  // which then means "unstake everything".
  const clampToStaked = (v) => {
    if (stakeMode !== 'unstake' || !stakeSummary || !v) return v
    const r = parseAmountToRaw(v, TOKEN_DECIMALS)
    return r !== null && r > stakeSummary.value + UNSTAKE_ALL_TOLERANCE ? rawToInputString(stakeSummary.value, TOKEN_DECIMALS) : v
  }
  const handleAmountChange = (raw) => {
    setAmount(clampToStaked(normalizeDecimalInput(raw)))
  }
  // Switching to Unstake (or a refreshed position) re-applies the cap to what is already
  // typed, and an amount that means "everything" follows the exact current value — so the
  // field always shows the same number as the panel.
  useEffect(() => {
    if (stakeMode !== 'unstake' || !stakeSummary || !amount) return
    const exact = rawToInputString(stakeSummary.value, TOKEN_DECIMALS)
    const next = coversWholeStake(parseAmountToRaw(amount, TOKEN_DECIMALS), stakeSummary.value) ? exact : clampToStaked(amount)
    if (next !== amount) setAmount(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stakeMode, stakeSummary])
  const unstakeIsAll = (() => {
    if (stakeMode !== 'unstake' || !stakeSummary) return false
    if (!amount || !amount.trim()) return true
    return coversWholeStake(parseAmountToRaw(amount, TOKEN_DECIMALS), stakeSummary.value)
  })()

  // h173k that withAutoSOL may spend buying SOL for a stake (first stake pays the
  // UserStake account rent). Same idea as sendFeeReserveH173K for normal sends.
  const stakeExtraSOL = stakingAvailable && !stakeState.user.exists ? USER_STAKE_RENT_SOL : 0
  useEffect(() => {
    if (stakeMode !== 'stake' && stakeMode !== 'add') { setStakeFeeReserveH173K(0); return }
    let cancelled = false
    ;(async () => {
      try {
        const est = await estimateAutoSOLCostH173K(stakeExtraSOL)
        if (!cancelled) setStakeFeeReserveH173K(est.estimateFailed ? 0 : (est.h173kForSwap || 0))
      } catch { if (!cancelled) setStakeFeeReserveH173K(0) }
    })()
    return () => { cancelled = true }
  }, [stakeMode, stakeExtraSOL, estimateAutoSOLCostH173K])

  const prepareStake = async () => {
    const amountRaw = parseAmountToRaw(amount, TOKEN_DECIMALS)
    if (!amountRaw || amountRaw <= 0n) { showToast(t('main.enterValidAmount'), 'error'); return }
    const amountNum = rawNum(amountRaw)
    setStakeBusy(true)
    try {
      const fresh = await loadStaking()
      if (!fresh?.available) { showToast(t('staking.loadFailed'), 'error'); return }
      if (fresh.isAdmin) { showToast(t('staking.adminCannotStake'), 'error'); return }
      const extraSOL = fresh.user.exists ? 0 : USER_STAKE_RENT_SOL
      const est = await estimateAutoSOLCostH173K(extraSOL)
      if (est.willSwap && !est.canSwap) { showToast(t('send.errNeedSolDeposit'), 'error'); return }
      const feeReserve = est.estimateFailed ? 0 : (est.h173kForSwap || 0)
      setStakeFeeReserveH173K(feeReserve)
      if (amountNum + feeReserve > balance) {
        showToast(t('send.errAmountPlusSwap', {
          amt: formatH173K(amountNum), swap: formatH173K(feeReserve),
          total: formatH173K(amountNum + feeReserve), have: formatH173K(balance),
          max: formatH173K(Math.max(0, balance - feeReserve)),
        }), 'error')
        return
      }
      const { pool: syncedPool } = simulateSync(fresh.pool, fresh.user)
      if (sharesForAmount(syncedPool, amountRaw) === 0n) { showToast(t('staking.errors.TooSmallDeposit'), 'error'); return }

      let bonus = null
      const code = bonusCode.trim()
      const codeAllowed = stakeMode === 'stake' || (stakeMode === 'add' && !simulateSync(fresh.pool, fresh.user).user.bonusActive)
      if (codeAllowed && code) {
        if (simulateSync(fresh.pool, fresh.user).user.bonusActive) {
          showToast(t('staking.errors.BonusAlreadyActive'), 'error'); return
        }
        const found = await lookupBonusCode(connection, fresh.poolPda, publicKey, code)
        if (!found) { showToast(t('staking.errors.InvalidCode'), 'error'); return }
        bonus = { code, pda: found.pda, bonusBps: found.bonusBps, bonusCap: found.bonusCap }
      }
      setStakeConfirm({ action: stakeMode, amountRaw, bonus, extraSOL })
    } catch (e) {
      console.error('prepareStake:', e)
      showToast(t('send.txFailed', { msg: e.message }), 'error')
    } finally { setStakeBusy(false) }
  }

  const prepareUnstake = async () => {
    setStakeBusy(true)
    try {
      const fresh = await loadStaking()
      if (!fresh?.available) { showToast(t('staking.loadFailed'), 'error'); return }
      const sum = positionSummary(fresh.pool, fresh.user)
      if (sum.shares === 0n) { showToast(t('staking.errors.InsufficientShares'), 'error'); return }
      let plan
      if (!amount || !amount.trim()) {
        plan = { shares: U64_MAX, expected: sum.value, all: true }
      } else {
        const amountRaw = parseAmountToRaw(amount, TOKEN_DECIMALS)
        if (!amountRaw || amountRaw <= 0n) { showToast(t('main.enterValidAmount'), 'error'); return }
        // Within UNSTAKE_ALL_TOLERANCE of the stake (either way) = unstake everything.
        try { plan = sharesToUnstake(fresh.pool, fresh.user, amountRaw) } catch (e) {
          if (e.message === 'EXCEEDS') {
            showToast(t('staking.errExceeds', { n: fmtRaw(sum.value) }), 'error'); return
          }
          throw e
        }
      }
      setStakeConfirm({
        action: 'unstake', shares: plan.shares, expected: plan.expected, all: plan.all,
        remaining: plan.all ? 0n : sum.value - plan.expected, endsBonus: plan.all && sum.bonusActive,
      })
    } catch (e) {
      console.error('prepareUnstake:', e)
      showToast(t('send.txFailed', { msg: e.message }), 'error')
    } finally { setStakeBusy(false) }
  }

  const prepareClaim = async () => {
    setStakeBusy(true)
    try {
      const fresh = await loadStaking()
      if (!fresh?.available) { showToast(t('staking.loadFailed'), 'error'); return }
      const sum = positionSummary(fresh.pool, fresh.user)
      if (sum.claimable === 0n) { showToast(t('staking.errors.NoProfit'), 'error'); return }
      setStakeConfirm({ action: 'claim', expected: sum.claimable, remaining: sum.value - sum.claimable })
    } catch (e) {
      console.error('prepareClaim:', e)
      showToast(t('send.txFailed', { msg: e.message }), 'error')
    } finally { setStakeBusy(false) }
  }

  const executeStakeAction = () => duringCriticalOperation(executeStakeActionInner)
  const executeStakeActionInner = async () => {
    const c = stakeConfirm
    if (!c || !stakeState?.available) return
    setLoading(true)
    try {
      const onSwap = (swapInfo) => {
        if (swapInfo.status === 'swapping') showToast(t('send.swappingH173kForSol'), 'info')
        else if (swapInfo.status === 'swapped') {
          showToast(t('main.swappedForSol', { h: formatSmartNumber(swapInfo.h173kUsed), s: swapInfo.solReceived.toFixed(4) }), 'info')
          if (onRefresh) onRefresh()
        }
      }
      let sig
      if (c.action === 'stake' || c.action === 'add') {
        sig = await withAutoSOL(() => sendStake(connection, sessionWallet, stakeState, c.amountRaw, c.bonus), onSwap, c.extraSOL || 0)
      } else if (c.action === 'unstake') {
        sig = await withAutoSOL(() => sendUnstake(connection, sessionWallet, stakeState, c.shares), onSwap, 0)
      } else {
        sig = await withAutoSOL(() => sendClaimProfit(connection, sessionWallet, stakeState), onSwap, 0)
      }
      setStakeDone({ action: c.action, amountRaw: c.amountRaw ?? c.expected ?? 0n, sig })
      setStakeConfirm(null)
      showToast(t('send.txSent'), 'success')
      loadStaking()
      onRefresh()
    } catch (err) {
      console.error('Staking error:', err)
      const name = stakingErrorName(err)
      if (err.message?.includes('Wallet is locked') || !sessionWallet.isUnlocked()) {
        showToast(t('common.sessionExpired'), 'error')
      } else if (name && t(`staking.errors.${name}`) !== `staking.errors.${name}`) {
        showToast(t(`staking.errors.${name}`), 'error')
      } else {
        showToast(t('send.txFailed', { msg: err.message }), 'error')
      }
    } finally { setLoading(false) }
  }


  // Live estimate for USDT mode: probable USDT output + price impact (the "slippage"
  // shown in the UI), plus the h173k that would be reserved to buy SOL for fees.
  useEffect(() => {
    if (!sendAsUsdt) { setUsdtQuote(null); setUsdtFeeReserveH173K(0); return }
    const amt = parseFloat(amount)
    let cancelled = false
    ;(async () => {
      // Quote the h173k -> USDT conversion for the entered amount.
      if (amt && amt > 0) {
        try {
          const q = await getUsdtQuote('h173ktoUSDT', amt)
          if (!cancelled) setUsdtQuote({ outputAmount: q.outputAmount, priceImpact: q.priceImpact })
        } catch { if (!cancelled) setUsdtQuote(null) }
      } else if (!cancelled) {
        setUsdtQuote(null)
      }
      // Estimate the h173k that withAutoSOL would spend to buy SOL for this send's fees.
      try {
        let recipientPk = null
        try { recipientPk = new PublicKey(recipient) } catch { /* not yet valid */ }
        const extraSOL = await estimateSendAsUsdtSOL(recipientPk)
        const est = await estimateAutoSOLCostH173K(extraSOL)
        if (!cancelled) setUsdtFeeReserveH173K(est.estimateFailed ? 0 : (est.h173kForSwap || 0))
      } catch { if (!cancelled) setUsdtFeeReserveH173K(0) }
    })()
    return () => { cancelled = true }
  }, [sendAsUsdt, amount, recipient, getUsdtQuote, estimateSendAsUsdtSOL, estimateAutoSOLCostH173K])

  // Same estimate for the NORMAL send path: h173k that withAutoSOL would spend buying
  // the SOL this send needs (recipient ATA rent + sponsor top-up). Independent of the
  // entered amount, so it does not re-query on every keystroke.
  useEffect(() => {
    if (sendAsUsdt) { setSendFeeReserveH173K(0); return }
    let cancelled = false
    ;(async () => {
      try {
        const { extraSOL } = await estimateSendExtraSOL(connection, recipient, sponsorThisSend)
        const est = await estimateAutoSOLCostH173K(extraSOL)
        if (!cancelled) setSendFeeReserveH173K(est.estimateFailed ? 0 : (est.h173kForSwap || 0))
      } catch { if (!cancelled) setSendFeeReserveH173K(0) }
    })()
    return () => { cancelled = true }
  }, [sendAsUsdt, recipient, sponsorThisSend, connection, estimateAutoSOLCostH173K])
  
  // Get referrer and referral bonus info (bonus is paid separately, best-effort)
  const referrer = getReferrer()
  const referralBonusInfo = referrer ? getReferralBonusInfo(price) : null
  
  const handleScan = (data) => {
    if (data.address) { setRecipient(data.address); if (data.amount) setAmount(data.amount.toString()) }
    setShowScanner(false)
  }
  
  const validateAndProceed = async () => {
    if (!recipient.trim()) { showToast(t('send.enterRecipient'), 'error'); return }
    try { new PublicKey(recipient) } catch { showToast(t('send.invalidAddress'), 'error'); return }
    const sendAmount = parseFloat(amount)
    if (!sendAmount || sendAmount <= 0) { showToast(t('main.enterValidAmount'), 'error'); return }
    
    // The referral bonus is paid separately (best-effort) AFTER the send, and is skipped
    // if it doesn't fit — so it never blocks the send and is not counted here.
    if (sendAmount > balance) {
      showToast(t('send.insufficientBalance'), 'error')
      return
    }

    // ===== SEND AS USDT =====
    // The entered h173k amount converts to USDT and is transferred. SOL for the
    // conversion + transfer fees is bought from h173k, so we must reserve that h173k on
    // top of the amount being sent — and surface it (MAD-contract style) if it doesn't fit.
    if (sendAsUsdt) {
      // ---- Price-impact guard ----
      // Re-read the setting (it may have been changed in Settings since this view
      // mounted) and re-quote so the decision is made on live pool reserves.
      const guard = getUsdtPriceImpactGuard()
      setImpactGuard(guard)
      if (guard.enabled) {
        let quotedImpact = null
        try {
          const q = await getUsdtQuote('h173ktoUSDT', sendAmount)
          setUsdtQuote({ outputAmount: q.outputAmount, priceImpact: q.priceImpact })
          quotedImpact = q.priceImpact
        } catch {
          // Fall back to the last live preview rather than silently letting the
          // withdrawal through unchecked.
          quotedImpact = usdtQuote ? usdtQuote.priceImpact : null
        }
        if (quotedImpact === null) {
          showToast(t('send.impactQuoteFailed'), 'error')
          return
        }
        if (roundPct(quotedImpact) > roundPct(guard.maxPct)) {
          showToast(t('send.impactBlocked', {
            impact: showPct(quotedImpact),
            limit: showPct(guard.maxPct),
          }), 'error')
          return
        }
      }

      let recipientPk = null
      try { recipientPk = new PublicKey(recipient) } catch { /* validated above */ }
      const extraSOL = await usdtSwap.estimateSendAsUsdtSOL(recipientPk)
      const est = await estimateAutoSOLCostH173K(extraSOL)
      if (est.willSwap && !est.canSwap) {
        showToast(t('send.errNeedSolDeposit'), 'error')
        return
      }
      const feeReserve = est.estimateFailed ? 0 : est.h173kForSwap
      setUsdtFeeReserveH173K(feeReserve)
      if (sendAmount + feeReserve > balance) {
        showToast(t('send.errUsdtPlusSwap', {
          amt: formatH173K(sendAmount),
          swap: formatH173K(feeReserve),
          total: formatH173K(sendAmount + feeReserve),
          have: formatH173K(balance),
          max: formatH173K(Math.max(0, balance - feeReserve)),
        }), 'error')
        return
      }
      setSponsorAmtState(0)
      setExtraSOLNeeded(extraSOL)
      setConfirmStep(true)
      return
    }

    // Pre-calculate sponsor amount + recipient ATA cost (shared helper — same numbers
    // the MAX button and the reserve hint use).
    // No sender cap here — withAutoSOL handles reserves via TARGET = replenishTo + swapTxCost + extraSOLNeeded.
    // After replenish sender has TARGET SOL, spends extraSOLNeeded, keeps replenishTo + swapTxCost as reserve.
    const { sponsorAmt, recipientAtaRent } = await estimateSendExtraSOL(connection, recipient, sponsorThisSend)

    // ===== h173k RESERVED FOR SOL FEES =====
    // withAutoSOL buys the SOL above with h173k, in a SEPARATE transaction that runs
    // BEFORE the send. Without reserving that h173k, sending MAX would let the swap
    // succeed and then leave the transfer itself short — the swap is not rolled back.
    const estNormal = await estimateAutoSOLCostH173K(sponsorAmt + recipientAtaRent)
    if (estNormal.willSwap && !estNormal.canSwap) {
      showToast(t('send.errNeedSolDeposit'), 'error')
      return
    }
    const feeReserveNormal = estNormal.estimateFailed ? 0 : (estNormal.h173kForSwap || 0)
    setSendFeeReserveH173K(feeReserveNormal)
    if (sendAmount + feeReserveNormal > balance) {
      showToast(t('send.errAmountPlusSwap', {
        amt: formatH173K(sendAmount),
        swap: formatH173K(feeReserveNormal),
        total: formatH173K(sendAmount + feeReserveNormal),
        have: formatH173K(balance),
        max: formatH173K(Math.max(0, balance - feeReserveNormal)),
      }), 'error')
      return
    }
    setSponsorAmtState(sponsorAmt)
    // extraSOLNeeded = everything this send will spend on SOL:
    // sponsor transfer to recipient + recipient token ATA creation rent
    setExtraSOLNeeded(sponsorAmt + recipientAtaRent)
    
    setConfirmStep(true)
  }
  
  // A send (possibly preceded by an h173k→SOL top-up swap) must not be cut in half by
  // the background lock — the lock waits until it finishes (see backgroundLock.js).
  const handleSend = () => duringCriticalOperation(handleSendInner)
  const handleSendInner = async () => {
    setLoading(true)
    try {
      const recipientPubkey = new PublicKey(recipient)
      const sendAmount = parseFloat(amount)
      const amountLamports = Math.floor(sendAmount * Math.pow(10, TOKEN_DECIMALS))

      // ===== SEND AS USDT =====
      // Two retry-safe phases: (1) convert h173k -> USDT (no slippage limit), then
      // (2) transfer the USDT actually received. SOL for both is bought from h173k.
      if (sendAsUsdt) {
        // ---- Final price-impact check ----
        // validateAndProceed checked this, but the user may have sat on the confirm
        // screen while the pool moved, and convertH173KtoUSDT itself fills at any
        // price. This is the last point at which the withdrawal can still be aborted
        // without anything having been signed.
        const guard = getUsdtPriceImpactGuard()
        if (guard.enabled) {
          let finalImpact
          try {
            const q = await getUsdtQuote('h173ktoUSDT', sendAmount)
            finalImpact = q.priceImpact
          } catch {
            showToast(t('send.impactQuoteFailed'), 'error')
            setConfirmStep(false)
            return
          }
          if (roundPct(finalImpact) > roundPct(guard.maxPct)) {
            setImpactGuard(guard)
            setUsdtQuote((prev) => ({ ...(prev || {}), priceImpact: finalImpact }))
            showToast(t('send.impactBlocked', {
              impact: showPct(finalImpact),
              limit: showPct(guard.maxPct),
            }), 'error')
            setConfirmStep(false)
            return
          }
        }

        const onSwap = (swapInfo) => {
          if (swapInfo.status === 'swapping') {
            showToast(t('send.swappingH173kForSol'), 'info')
          } else if (swapInfo.status === 'swapped') {
            showToast(t('main.swappedForSol', { h: formatSmartNumber(swapInfo.h173kUsed), s: swapInfo.solReceived.toFixed(4) }), 'info')
            if (onRefresh) onRefresh()
          }
        }

        // Pause the background auto-converter so it can't grab the USDT we're about to
        // hold between the conversion and the transfer.
        beginSendAsUsdt()
        try {
          showToast(t('send.convertingToUsdt'), 'info')
          const conv = await withAutoSOL(
            () => usdtSwap.convertH173KtoUSDT(sendAmount),
            onSwap,
            extraSOLNeeded
          )
          const usdtRaw = conv.usdtReceivedRaw
          if (!usdtRaw || usdtRaw <= 0n) {
            throw new Error('Conversion produced no USDT')
          }

          // Reserve the recipient USDT ATA rent only if that ATA really has to be created.
          // Reserving it unconditionally made withAutoSOL try to buy SOL the transfer does
          // not need — which, after a MAX send has spent all h173k, failed with NO_H173K and
          // left the converted USDT unsent. If the check itself fails, keep the old
          // (conservative) assumption that the ATA is missing.
          let recipientUsdtAtaRent = 0.00204
          try {
            const recipientUsdtAta = await getAssociatedTokenAddress(USDT_MINT, recipientPubkey)
            if (await connection.getAccountInfo(recipientUsdtAta)) recipientUsdtAtaRent = 0
          } catch { /* keep conservative default */ }

          const sig = await withAutoSOL(
            () => usdtSwap.transferUsdt(recipientPubkey, usdtRaw),
            onSwap,
            recipientUsdtAtaRent + 0.000005 // recipient USDT ATA (only if new) + base fee
          )

          setSentToken('USDT')
          setSentUsdtAmount(conv.usdtReceived)
          setTxSignature(sig)
          showToast(t('send.txSent'), 'success')
          // Pay the referral bonus in h173k, best-effort — exactly as a normal send does.
          // payReferralBonusSafe checks the sender's h173k balance and SOL floor itself and
          // skips if paying it could affect the wallet, and runs in its own fire-and-forget
          // transaction, so it can never block or fail the USDT send.
          try {
            const senderAta = await getAssociatedTokenAddress(TOKEN_MINT, publicKey)
            payReferralBonusSafe(connection, sessionWallet, senderAta, price, recipient).catch(() => {})
          } catch { /* best-effort */ }
          onRefresh()
        } finally {
          endSendAsUsdt()
        }
        return
      }

      // Use withAutoSOL wrapper for the entire send operation
      const signature = await withAutoSOL(
        async () => {
          const senderTokenAccount = await getAssociatedTokenAddress(TOKEN_MINT, publicKey)
          const recipientTokenAccount = await getAssociatedTokenAddress(TOKEN_MINT, recipientPubkey)
          
          const transaction = new Transaction()
          
          // Create recipient token account if needed
          try { await getAccount(connection, recipientTokenAccount) } 
          catch { transaction.add(createAssociatedTokenAccountInstruction(publicKey, recipientTokenAccount, recipientPubkey, TOKEN_MINT)) }
          
          // Main transfer
          transaction.add(createTransferInstruction(senderTokenAccount, recipientTokenAccount, publicKey, amountLamports))
          
          // Sponsor transfer — amount pre-calculated and capped in validateAndProceed.
          // withAutoSOL already replenished enough SOL to cover this.
          if (sponsorThisSend && sponsorAmtState > 0) {
            transaction.add(
              SystemProgram.transfer({
                fromPubkey: publicKey,
                toPubkey: recipientPubkey,
                lamports: Math.round(sponsorAmtState * LAMPORTS_PER_SOL)
              })
            )
          }

          // NOTE: the referral bonus is intentionally NOT part of this transaction. It is
          // paid separately and best-effort after the send succeeds (see handleSend below),
          // so it can never make the send itself fail.
          
          const { blockhash } = await connection.getLatestBlockhash()
          transaction.recentBlockhash = blockhash
          transaction.feePayer = publicKey
          
          const signed = sessionWallet.signTransaction(transaction)
          const sig = await connection.sendRawTransaction(signed.serialize())
          await connection.confirmTransaction(sig, 'confirmed')
          return sig
        },
        (swapInfo) => {
          if (swapInfo.status === 'swapping') {
            showToast(t('send.swappingH173kForSol'), 'info')
          } else if (swapInfo.status === 'swapped') {
            showToast(t('main.swappedForSol', { h: formatSmartNumber(swapInfo.h173kUsed), s: swapInfo.solReceived.toFixed(4) }), 'info')
            if (onRefresh) onRefresh()
          }
        },
        extraSOLNeeded  // sponsor transfer + recipient ATA rent — withAutoSOL factors this into replenish target
      )
      
      setTxSignature(signature)
      showToast(t('send.txSent'), 'success')
      // Pay the referral bonus separately and best-effort — never affects the send. Skipped
      // if it doesn't fit, and not paid when the recipient IS the referrer.
      try {
        const senderAta = await getAssociatedTokenAddress(TOKEN_MINT, publicKey)
        payReferralBonusSafe(connection, sessionWallet, senderAta, price, recipient).catch(() => {})
      } catch { /* best-effort */ }
      onRefresh()
    } catch (err) { 
      console.error('Send error:', err)
      // Check if wallet session expired
      if (err.message.includes('Wallet is locked') || !sessionWallet.isUnlocked()) {
        showToast(t('common.sessionExpired'), 'error')
      } else {
        showToast(t('send.txFailed', { msg: err.message }), 'error')
      }
    }
    finally { setLoading(false) }
  }
  
  if (stakeDone) {
    const titles = { stake: 'staking.successStake', add: 'staking.successAdd', unstake: 'staking.successUnstake', claim: 'staking.successClaim' }
    return (
      <div className="send-view">
        <div className="success-card">
          <div className="success-icon">✓</div>
          <h2>{t(titles[stakeDone.action])}</h2>
          <p className="success-amount">{stakeDone.action === 'unstake' || stakeDone.action === 'claim' ? '≈ ' : ''}{fmtRaw(stakeDone.amountRaw)} h173k</p>
          <a href={`https://solscan.io/tx/${stakeDone.sig}`} target="_blank" rel="noopener noreferrer" className="tx-link">{t('send.viewOnSolscan')}</a>
          <button className="btn btn-primary" onClick={onBack}>{t('common.done')}</button>
        </div>
      </div>
    )
  }

  if (stakeConfirm) {
    const c = stakeConfirm
    const titles = { stake: 'staking.confirmStakeTitle', add: 'staking.confirmAddTitle', unstake: 'staking.confirmUnstakeTitle', claim: 'staking.confirmClaimTitle' }
    const isDeposit = c.action === 'stake' || c.action === 'add'
    return (
      <div className="send-view">
        <div className="view-header"><button className="back-btn" onClick={() => setStakeConfirm(null)} disabled={loading}><BackIcon size={16} /> {t('common.back')}</button><h2>{t(titles[c.action])}</h2></div>
        <div className="confirm-card">
          {isDeposit ? (
            <div className="confirm-row"><span className="confirm-label">{t('staking.amountToStake')}</span><span className="confirm-value">{fmtRaw(c.amountRaw)} h173k</span></div>
          ) : (
            <div className="confirm-row"><span className="confirm-label">{t('staking.youReceive')}</span><span className="confirm-value">≈ {fmtRaw(c.expected)} h173k</span></div>
          )}
          {c.bonus && (
            <div className="confirm-row referral-row">
              <span className="confirm-label">{t('staking.bonusCodeRow')}</span>
              <span className="confirm-value referral-value">{t('staking.bonusTerms', { pct: formatNumber(c.bonus.bonusBps / 100, 2), cap: fmtRaw(c.bonus.bonusCap) })}</span>
            </div>
          )}
          {!isDeposit && (
            <div className="confirm-row"><span className="confirm-label">{t('staking.remainingStake')}</span><span className="confirm-value">≈ {fmtRaw(c.remaining || 0n)} h173k</span></div>
          )}
          {isDeposit && c.extraSOL > 0 && (
            <div className="confirm-row"><span className="confirm-label">{t('staking.accountRent')}</span><span className="confirm-value">{formatNumber(c.extraSOL, 6)} SOL</span></div>
          )}
          {isDeposit && stakeFeeReserveH173K > 0 && (
            <div className="confirm-row"><span className="confirm-label">{t('send.solReserve')}</span><span className="confirm-value">{formatH173K(stakeFeeReserveH173K)} h173k</span></div>
          )}
          <div className="confirm-row"><span className="confirm-label">{t('send.networkFee')}</span><span className="confirm-value">~0.000005 SOL</span></div>
          {c.endsBonus && <div className="impact-warning">{t('staking.endsBonusWarning')}</div>}
          {isDeposit && <div className="form-hint stake-confirm-hint">{t('staking.infoLine', { min: fmtPct(MIN_APY) })}</div>}
          <button className="btn btn-primary btn-action" onClick={executeStakeAction} disabled={loading || swapLoading}>
            {loading ? (swapLoading ? t('send.swappingSol') : t('staking.processing')) : t('staking.confirmBtn')}
          </button>
        </div>
      </div>
    )
  }

  if (txSignature) {
    return (
      <div className="send-view">
        <div className="success-card">
          <div className="success-icon">✓</div>
          <h2>{t('send.successTitle')}</h2>
          <p className="success-amount">{sentToken === 'USDT' ? `${formatNumber(sentUsdtAmount, 2)} USDT` : `${formatH173K(parseFloat(amount))} h173k`}</p>
          <p className="success-to">{t('send.successTo', { addr: shortenAddress(recipient) })}</p>
          <a href={`https://solscan.io/tx/${txSignature}`} target="_blank" rel="noopener noreferrer" className="tx-link">{t('send.viewOnSolscan')}</a>
          <button className="btn btn-primary" onClick={onBack}>{t('common.done')}</button>
        </div>
      </div>
    )
  }
  
  if (showScanner) {
    return (
      <div className="send-view">
        <div className="view-header"><button className="back-btn" onClick={() => setShowScanner(false)}><BackIcon size={16} /> {t('common.back')}</button><h2>{t('send.scanTitle')}</h2></div>
        <QRCodeScanner onScan={handleScan} onError={() => showToast(t('send.scannerError'), 'error')} />
      </div>
    )
  }
  
  if (confirmStep) {
    return (
      <div className="send-view">
        <div className="view-header"><button className="back-btn" onClick={() => setConfirmStep(false)}><BackIcon size={16} /> {t('common.back')}</button><h2>{t('send.confirmTitle')}</h2></div>
        <div className="confirm-card">
          <div className="confirm-row"><span className="confirm-label">{sendAsUsdt ? t('send.amountToConvert') : t('send.amount')}</span><span className="confirm-value">{formatH173K(parseFloat(amount))} h173k{usdValue && <span className="confirm-usd">({formatUSD(usdValue)})</span>}</span></div>
          {sendAsUsdt && (
            <>
              <div className="confirm-row"><span className="confirm-label">{t('send.recipientReceivesApprox')}</span><span className="confirm-value">≈ {usdtQuote ? formatNumber(usdtQuote.outputAmount, 2) : '—'} USDT</span></div>
              <div className="confirm-row"><span className="confirm-label">{t('send.estimatedSlippage')}</span><span className="confirm-value">≈ {usdtQuote ? showPct(usdtQuote.priceImpact) : '—'}%</span></div>
              {usdtFeeReserveH173K > 0 && (
                <div className="confirm-row"><span className="confirm-label">{t('send.solReserve')}</span><span className="confirm-value">{formatH173K(usdtFeeReserveH173K)} h173k</span></div>
              )}
            </>
          )}
          <div className="confirm-row"><span className="confirm-label">{t('send.to')}</span><span className="confirm-value address">{shortenAddress(recipient)}</span></div>
          {referrer && referralBonusInfo && referralBonusInfo.tokenAmount && (
            <div className="confirm-row referral-row">
              <span className="confirm-label">{t('send.referralBonus')}</span>
              <span className="confirm-value referral-value">+{formatH173K(referralBonusInfo.tokenAmount)} h173k <span className="confirm-usd">(${referralBonusInfo.usdAmount})</span></span>
            </div>
          )}
          <div className="confirm-row"><span className="confirm-label">{t('send.networkFee')}</span><span className="confirm-value">~0.000005 SOL</span></div>
          {sponsorAmtState > 0 && (
            <div className="confirm-row"><span className="confirm-label">{t('send.recipientTopup')}</span><span className="confirm-value">{formatNumber(sponsorAmtState, 6)} SOL</span></div>
          )}
          {referrer && referralBonusInfo && referralBonusInfo.tokenAmount && (
            <div className="confirm-row total-row">
              <span className="confirm-label">{t('send.total')}</span>
              <span className="confirm-value">{formatH173K(parseFloat(amount) + referralBonusInfo.tokenAmount)} h173k</span>
            </div>
          )}
          <button className="btn btn-primary btn-action" onClick={handleSend} disabled={loading || swapLoading}>{loading ? (swapLoading ? t('send.swappingSol') : t('send.sendingBtn')) : t('send.confirmAndSend')}</button>
        </div>
      </div>
    )
  }
  
  return (
    <div className="send-view">
      <div className="view-header"><button className="back-btn" onClick={onBack}><BackIcon size={16} /> {t('common.back')}</button><h2>{stakeMode ? t('staking.title') : t('send.title')}</h2></div>
      {stakeMode ? (
        <div className="form-group">
          <label className="form-label">{t('staking.bonusCodeLabel')}</label>
          <input
            type="text"
            className="form-input"
            placeholder={t('staking.bonusCodePlaceholder')}
            value={bonusCodeEnabled ? bonusCode : ''}
            onChange={(e) => setBonusCode(e.target.value)}
            disabled={!bonusCodeEnabled}
            autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          />
          {stakeMode === 'add' && !bonusCodeEnabled && <div className="form-hint">{t('staking.bonusCodeAddHint')}</div>}
        </div>
      ) : (
        <div className="form-group">
          <label className="form-label">{t('send.recipientLabel')}</label>
          <div className="input-with-action">
            <input type="text" className="form-input" placeholder={t('send.recipientPlaceholder')} value={recipient} onChange={(e) => setRecipient(e.target.value)} />
            <button className="input-action-btn" onClick={() => setShowScanner(true)}><ScanIcon size={18} /></button>
          </div>
        </div>
      )}
      <div className="form-group">
        <label className={`checkbox-row${stakeMode ? ' checkbox-row--disabled' : ''}`}>
          <input type="checkbox" checked={sendAsUsdt} disabled={!!stakeMode} onChange={(e) => setSendAsUsdt(e.target.checked)} />
          <span>{t('send.sendAsUsdt')}</span>
        </label>
        {sendAsUsdt && (
          <div className="form-hint">
            {t('send.sendAsUsdtHint')}{' '}
            {impactGuard.enabled
              ? t('send.sendAsUsdtGuarded', { limit: showPct(impactGuard.maxPct) })
              : t('send.sendAsUsdtNoLimit')}
          </div>
        )}
      </div>
      {!globalSponsor && !sendAsUsdt && (
        <div className="form-group">
          <label className={`checkbox-row${stakeMode ? ' checkbox-row--disabled' : ''}`}>
            <input type="checkbox" checked={sponsorOnce} disabled={!!stakeMode} onChange={(e) => setSponsorOnce(e.target.checked)} />
            <span>{t('send.sponsorOnce')}</span>
          </label>
          {sponsorOnce && <div className="form-hint">{t('send.sponsorOnceHint')}</div>}
        </div>
      )}

      {/* ===== STAKING ===== */}
      {(stakeState || stakeLoading || stakeLoadFailed) && (
        <div className="form-group staking-group">
          {stakingAllowed && !isStaker && (
            <label className="checkbox-row">
              <input type="checkbox" checked={stakeMode === 'stake'} onChange={(e) => toggleStakeMode('stake', e.target.checked)} />
              <span>{t('staking.stake')}</span>
            </label>
          )}
          {stakingAllowed && isStaker && (
            <>
              <label className="checkbox-row">
                <input type="checkbox" checked={stakeMode === 'unstake'} onChange={(e) => toggleStakeMode('unstake', e.target.checked)} />
                <span>{t('staking.unstake')}</span>
              </label>
              <label className="checkbox-row stake-sub-checkbox">
                <input type="checkbox" checked={stakeMode === 'add'} onChange={(e) => toggleStakeMode('add', e.target.checked)} />
                <span>{t('staking.addStake')}</span>
              </label>
            </>
          )}

          <div className="staking-card">
            <div className="staking-card-head">
              <button
                type="button"
                className="staking-collapse-btn"
                onClick={toggleStakePanel}
                aria-expanded={stakePanelOpen}
                aria-label={stakePanelOpen ? t('staking.collapse') : t('staking.expand')}
                title={stakePanelOpen ? t('staking.collapse') : t('staking.expand')}
              >
                <span className={`staking-chevron${stakePanelOpen ? ' open' : ''}`}><ChevronRightIcon size={16} /></span>
                <span className="staking-card-title">{t('staking.title')}</span>
                {apyInfo && <span className="staking-card-apy">{t('staking.apy', { apy: fmtPct(apyInfo.apy) })}</span>}
              </button>
              <button
                type="button"
                className="staking-refresh-btn"
                onClick={() => loadStaking()}
                disabled={stakeLoading}
                aria-label={t('staking.refresh')}
                title={t('staking.refresh')}
              >{stakeLoading ? '…' : '↻'}</button>
            </div>
            {stakeLoadFailed && !stakingAvailable && <div className="form-hint staking-error">{t('staking.loadFailed')}</div>}
            {!stakeLoadFailed && stakeState && !stakeState.available && (
              <div className="form-hint staking-error">
                {stakeState.reason === 'program_missing' ? t('staking.programNotFound') : t('staking.notAvailable')}
                <div className="staking-pool-addr">{t('staking.poolAddress', { addr: stakeState.poolPda ? shortenAddress(stakeState.poolPda.toBase58()) : '—' })}{stakeState.reason ? ` · ${stakeState.reason}` : ''}</div>
              </div>
            )}
            {stakeLoading && !stakeState && <div className="form-hint">{t('staking.loading')}</div>}
            {stakingAvailable && stakePanelOpen && (
              <>
                <div className="form-hint">{t('staking.infoLine', { min: fmtPct(MIN_APY) })}</div>
                {stakeState.isAdmin && <div className="form-hint staking-error">{t('staking.adminCannotStake')}</div>}
                {isStaker && (
                  <div className="staking-rows">
                    <div className="deposit-row"><span>{t('staking.staked')}</span>{stakeAmountCell(stakeSummary.value)}</div>
                    <div className="deposit-row"><span>{t('staking.principal')}</span>{stakeAmountCell(stakeSummary.principal)}</div>
                    <div className="deposit-row"><span>{t('staking.profitAvailable')}</span>{stakeAmountCell(stakeSummary.claimable, 'staking-profit')}</div>
                    <div className="deposit-row"><span>{t('staking.lifetimeProfit')}</span>{stakeAmountCell(stakeSummary.lifetimeProfit)}</div>
                    {stakeSummary.bonusActive && (
                      <div className="deposit-row"><span>{t('staking.bonus')}</span>
                        <div className="staking-val">
                          <div>{t('staking.bonusValue', {
                            pct: formatNumber(stakeSummary.bonusBps / 100, 2),
                            accrued: fmtRaw(stakeSummary.bonusAccrued),
                            cap: fmtRaw(stakeSummary.bonusCap),
                          })}</div>
                          {usdOfRaw(stakeSummary.bonusAccrued) !== null && (
                            <div className="staking-usd">≈ {fmtUsdSmall(usdOfRaw(stakeSummary.bonusAccrued))} / {fmtUsdSmall(usdOfRaw(stakeSummary.bonusCap))}</div>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="deposit-row"><span>{t('staking.poolShare')}</span><span>{formatNumber(stakeSummary.poolShare * 100, 4)}%</span></div>
                  </div>
                )}
                {stakeState.fetchedAt && (
                  <div className="form-hint staking-updated">{t('staking.updated', { time: new Date(stakeState.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}</div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <div className="form-group">
        <label className="form-label">{t('send.amountLabel')}</label>
        <div className="amount-input-wrapper">
          <input
            type="text" inputMode="decimal" autoComplete="off" onKeyDown={blockNonDecimalKeys} className="form-input" placeholder="0.00" value={amount}
            onChange={(e) => handleAmountChange(e.target.value)}
          />
          <button className="max-btn" onClick={() => {
            if (stakeMode === 'unstake' && stakeSummary) setAmount(rawToInputString(stakeSummary.value, TOKEN_DECIMALS))
            else if (stakeMode) setAmount(Math.max(0, balance - stakeFeeReserveH173K).toString())
            else setAmount(Math.max(0, balance - (sendAsUsdt ? usdtFeeReserveH173K : sendFeeReserveH173K)).toString())
          }}>MAX</button>
        </div>
        <div className="form-hint-row">
          <span className="form-hint">{stakeMode === 'unstake' && stakeSummary
            ? t('staking.stakedAvailable', { n: fmtRaw(stakeSummary.value) })
            : t('send.available', { n: formatH173K(balance) })}</span>
          {usdValue !== null && <span className="amount-usd-preview">{formatUSD(usdValue)}</span>}
        </div>
        {stakeMode === 'unstake' && <div className="form-hint">{t('staking.unstakeHint')}</div>}
        {(stakeMode === 'stake' || stakeMode === 'add') && stakeFeeReserveH173K > 0 && (
          <div className="form-hint">{t('send.solReserve')}: {formatH173K(stakeFeeReserveH173K)} h173k</div>
        )}
        {!stakeMode && !sendAsUsdt && sendFeeReserveH173K > 0 && (
          <div className="form-hint">
            {t('send.solReserve')}: {formatH173K(sendFeeReserveH173K)} h173k
          </div>
        )}
      </div>

      {sendAsUsdt && (() => {
        const amt = parseFloat(amount) || 0
        const total = amt + usdtFeeReserveH173K
        const insufficient = amt > 0 && total > balance
        return (
          <div className={`deposit-preview${insufficient ? ' deposit-preview--error' : ''}`}>
            <div className="deposit-row">
              <span>{t('send.recipientReceivesApprox')}</span>
              <span>≈ {usdtQuote && amt > 0 ? formatNumber(usdtQuote.outputAmount, 2) : '—'} USDT</span>
            </div>
            <div className={`deposit-row${impactExceeded ? ' deposit-row--error' : ''}`}>
              <span>{t('send.estimatedSlippage')}</span>
              <span>≈ {usdtQuote && amt > 0 ? showPct(usdtQuote.priceImpact) : '—'}%</span>
            </div>
            {impactGuard.enabled && (
              <div className="deposit-row">
                <span>{t('send.impactLimit')}</span>
                <span>{showPct(impactGuard.maxPct)}%</span>
              </div>
            )}
            {usdtFeeReserveH173K > 0 && (
              <div className="deposit-row">
                <span>{t('send.solReserve')}</span>
                <span>{formatH173K(usdtFeeReserveH173K)} h173k</span>
              </div>
            )}
            <div className={`deposit-row total${insufficient ? ' deposit-row--error' : ''}`}>
              <span>{t('send.requiredBalance')}</span>
              <span>{formatH173K(total)} h173k</span>
            </div>
            {insufficient && (
              <div className="deposit-row deposit-row--insufficient">
                <span>{t('send.insufficient')}</span>
                <span className="deposit-shortfall">−{formatH173K(total - balance)} h173k</span>
              </div>
            )}
            {impactExceeded && (
              <div className="impact-warning">
                {t('send.impactWarning', {
                  impact: showPct(usdtQuote.priceImpact),
                  limit: showPct(impactGuard.maxPct),
                })}
              </div>
            )}
          </div>
        )
      })()}

      {!stakeMode && (
        <button className="btn btn-primary btn-action" onClick={validateAndProceed} disabled={!recipient || !amount || impactExceeded || (sendAsUsdt && (parseFloat(amount) || 0) + usdtFeeReserveH173K > balance)}>{t('common.continue')}</button>
      )}
      {(stakeMode === 'stake' || stakeMode === 'add') && (
        <button className="btn btn-primary btn-action" onClick={prepareStake} disabled={!amount || stakeBusy}>
          {stakeBusy ? t('staking.processing') : (stakeMode === 'stake' ? t('staking.stakeBtn') : t('staking.addStakeBtn'))}
        </button>
      )}
      {stakeMode === 'unstake' && (
        <div className="stake-btn-row">
          <button className="btn btn-primary btn-action" onClick={prepareUnstake} disabled={stakeBusy}>
            {unstakeIsAll ? t('staking.unstakeAllBtn') : t('staking.unstakeAmountBtn', { n: fmtRaw(parseAmountToRaw(amount, TOKEN_DECIMALS) ?? 0n) })}
          </button>
          <button className="btn btn-primary btn-action" onClick={prepareClaim} disabled={stakeBusy || !stakeSummary || stakeSummary.claimable === 0n}>
            {t('staking.claimProfitBtn')}
          </button>
        </div>
      )}
    </div>
  )
}

// ========== RECEIVE VIEW ==========
function ReceiveView({ publicKey, onBack, showToast, onWin }) {
  const { t } = useTranslation()
  const address = publicKey.toString()
  // Use plain address for QR - universal, works for both SOL and any SPL tokens
  // Solana Pay format (solana:address) forces SOL in most wallets

  // Warn (once) that this wallet accepts ONLY h173k and SOL. After the user
  // acknowledges it, the modal no longer appears.
  const [showWarn, setShowWarn] = useState(() => !getReceiveWarnAck())
  const confirmWarn = () => { saveReceiveWarnAck(true); setShowWarn(false) }

  const handleCopy = async () => {
    const success = await copyToClipboard(address)
    showToast(success ? t('receive.addressCopied') : t('receive.copyFailed'), success ? 'success' : 'error')
  }
  
  return (
    <div className="receive-view">
      <div className="view-header"><button className="back-btn" onClick={onBack}><BackIcon size={16} /> {t('common.back')}</button><h2>{t('receive.title')}</h2></div>
      <div className="receive-card">
        <QRCodeGenerator data={address} size={220} />
        <div className="address-display" onClick={handleCopy}><span className="address-text">{address}</span><span className="copy-icon"><CopyIcon /></span></div>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button className="btn btn-secondary" style={{ flex: 1 }} onClick={handleCopy}>{t('receive.copyAddress')}</button>
          <button className="btn btn-action" style={{ flex: 1 }} onClick={onWin}>{t('receive.winH173k')}</button>
        </div>
      </div>
      <div className="receive-info">
        <p className="receive-usdt-notice">{t('receive.usdtAutoConvert')}</p>
        <p>{t('receive.info1')}</p>
        <p>{t('receive.info2')}</p>
      </div>
      {showWarn && (
        <div className="p2p-modal-overlay">
          <div className="p2p-modal" onClick={(e) => e.stopPropagation()}>
            <div className="p2p-modal-head"><h3>{t('receive.warnTitle')}</h3></div>
            <div className="escrow-info-card">
              <p className="receive-usdt-notice">{t('receive.usdtAutoConvert')}</p>
              <p>{t('receive.warnBody')}</p>
            </div>
            <button className="btn btn-action" onClick={confirmWarn}>{t('receive.warnConfirm')}</button>
          </div>
        </div>
      )}
    </div>
  )
}

// ========== HISTORY VIEW ==========
function HistoryView({ connection, publicKey, onBack, h173kDecimals }) {
  const { t } = useTranslation()
  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  
  // Pull to refresh state
  const historyListRef = useRef(null)
  const touchStartY = useRef(0)
  const isPulling = useRef(false)
  const [pullProgress, setPullProgress] = useState(0)
  
  const fetchHistory = useCallback(async () => {
    try {
      const ownerStr = publicKey.toString()
      const allTxs = []
      
      // Helper: delay function
      const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms))
      
      // Helper: fetch transaction with retry and rate limiting
      const fetchTxWithRetry = async (signature, maxRetries = 3) => {
        for (let attempt = 0; attempt < maxRetries; attempt++) {
          try {
            const tx = await connection.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0 })
            return tx
          } catch (err) {
            if (err?.message?.includes('429') || err?.status === 429) {
              const backoffDelay = Math.min(1000 * Math.pow(2, attempt), 5000)
              console.log(`Rate limited, waiting ${backoffDelay}ms before retry...`)
              await delay(backoffDelay)
            } else {
              throw err
            }
          }
        }
        return null
      }
      
      // Helper: process transactions in batches with rate limiting
      const processBatch = async (signatures, batchSize = 3, delayMs = 200) => {
        const results = []
        for (let i = 0; i < signatures.length; i += batchSize) {
          const batch = signatures.slice(i, i + batchSize)
          const batchResults = await Promise.all(batch.map(sig => fetchTxWithRetry(sig.signature)))
          results.push(...batchResults.map((tx, idx) => ({ tx, sig: batch[idx] })))
          
          // Add delay between batches to avoid rate limiting
          if (i + batchSize < signatures.length) {
            await delay(delayMs)
          }
        }
        return results
      }
      
      // 1. Fetch h173k token transactions
      const tokenAccount = await getAssociatedTokenAddress(TOKEN_MINT, publicKey)
      const tokenSignatures = await connection.getSignaturesForAddress(tokenAccount, { limit: 20 })
      
      await delay(100) // Small delay after getting signatures
      
      const tokenResults = await processBatch(tokenSignatures, 3, 250)
      
      for (const { tx, sig } of tokenResults) {
        try {
          if (!tx?.meta) continue
          
          const preBalances = tx.meta.preTokenBalances || []
          const postBalances = tx.meta.postTokenBalances || []
          
          const preB = preBalances.find(b => b.mint === TOKEN_MINT.toString() && b.owner === ownerStr)
          const postB = postBalances.find(b => b.mint === TOKEN_MINT.toString() && b.owner === ownerStr)
          
          const pre = preB?.uiTokenAmount?.uiAmount || 0
          const post = postB?.uiTokenAmount?.uiAmount || 0
          const diff = post - pre
          
          if (diff === 0) continue
          
          allTxs.push({ 
            signature: sig.signature, 
            blockTime: sig.blockTime, 
            type: diff > 0 ? 'receive' : 'send', 
            amount: Math.abs(diff),
            token: 'h173k',
            error: sig.err !== null 
          })
        } catch (err) { 
          console.error('Error parsing token tx:', sig.signature, err)
        }
      }
      
      // Filter valid token txs
      const validTokenTxs = allTxs.filter(tx => tx && tx.amount > 0 && !tx.error)
      
      await delay(300) // Delay before SOL transactions
      
      // 2. Fetch SOL transactions
      const solSignatures = await connection.getSignaturesForAddress(publicKey, { limit: 20 })
      
      // Filter out already processed signatures
      const newSolSignatures = solSignatures.filter(sig => 
        !validTokenTxs.some(t => t.signature === sig.signature)
      )
      
      await delay(100)
      
      const solResults = await processBatch(newSolSignatures, 3, 250)
      
      for (const { tx, sig } of solResults) {
        try {
          if (!tx?.meta) continue
          
          // Find account index for our publicKey
          const accountKeys = tx.transaction.message.accountKeys.map(k => k.pubkey?.toString() || k.toString())
          const accountIndex = accountKeys.findIndex(k => k === ownerStr)
          
          if (accountIndex === -1) continue
          
          const preSol = tx.meta.preBalances[accountIndex] || 0
          const postSol = tx.meta.postBalances[accountIndex] || 0
          const diff = (postSol - preSol) / LAMPORTS_PER_SOL
          
          // Skip tiny changes (likely just fees) - threshold 0.0001 SOL
          if (Math.abs(diff) < 0.0001) continue
          
          // If we're just paying fees (small negative amount), skip
          const fee = (tx.meta.fee || 0) / LAMPORTS_PER_SOL
          if (diff < 0 && Math.abs(diff) <= fee * 1.1) continue
          
          allTxs.push({ 
            signature: sig.signature, 
            blockTime: sig.blockTime, 
            type: diff > 0 ? 'receive' : 'send', 
            amount: Math.abs(diff),
            token: 'SOL',
            error: sig.err !== null 
          })
        } catch (err) { 
          console.error('Error parsing SOL tx:', sig.signature, err)
        }
      }
      
      await delay(300) // Delay before USDT transactions

      // 3. Fetch USDT transactions (genuine transfers to/from other wallets).
      // The auto-conversion swap (USDT<->h173k via the pool) is intentionally excluded:
      // it moves BOTH USDT and h173k in the same tx, so we skip any USDT change that
      // coincides with an h173k change and show only real incoming/outgoing USDT.
      try {
        const usdtAccount = await getAssociatedTokenAddress(USDT_MINT, publicKey)
        const usdtSignatures = await connection.getSignaturesForAddress(usdtAccount, { limit: 20 })
        const seenSigs = new Set(allTxs.map(tx => tx.signature))
        const newUsdtSignatures = usdtSignatures.filter(sig => !seenSigs.has(sig.signature))

        await delay(100)
        const usdtResults = await processBatch(newUsdtSignatures, 3, 250)

        for (const { tx, sig } of usdtResults) {
          try {
            if (!tx?.meta) continue
            const preBalances = tx.meta.preTokenBalances || []
            const postBalances = tx.meta.postTokenBalances || []

            const preU = preBalances.find(b => b.mint === USDT_MINT.toString() && b.owner === ownerStr)
            const postU = postBalances.find(b => b.mint === USDT_MINT.toString() && b.owner === ownerStr)
            const usdtDiff = (postU?.uiTokenAmount?.uiAmount || 0) - (preU?.uiTokenAmount?.uiAmount || 0)
            if (usdtDiff === 0) continue

            // If h173k ALSO changed in this tx, it's an auto-conversion swap — not a
            // USDT transfer. Skip it (the h173k side already appears in the h173k pass).
            const preH = preBalances.find(b => b.mint === TOKEN_MINT.toString() && b.owner === ownerStr)
            const postH = postBalances.find(b => b.mint === TOKEN_MINT.toString() && b.owner === ownerStr)
            const h173kDiff = (postH?.uiTokenAmount?.uiAmount || 0) - (preH?.uiTokenAmount?.uiAmount || 0)
            if (Math.abs(h173kDiff) > 1e-9) continue

            allTxs.push({
              signature: sig.signature,
              blockTime: sig.blockTime,
              type: usdtDiff > 0 ? 'receive' : 'send',
              amount: Math.abs(usdtDiff),
              token: 'USDT',
              error: sig.err !== null,
            })
          } catch (err) {
            console.error('Error parsing USDT tx:', sig.signature, err)
          }
        }
      } catch (err) {
        // No USDT account yet, or transient RPC error — just skip the USDT pass.
        console.log('USDT history pass skipped:', err?.message)
      }

      // Filter and sort
      const finalTxs = allTxs.filter(tx => tx && tx.amount > 0 && !tx.error)
      finalTxs.sort((a, b) => (b.blockTime || 0) - (a.blockTime || 0))
      
      setTransactions(finalTxs)
    } catch (err) { console.error('History fetch error:', err) }
    finally { setLoading(false) }
  }, [connection, publicKey])
  
  useEffect(() => {
    fetchHistory()
  }, [fetchHistory])
  
  // Handle manual refresh
  const handleRefresh = useCallback(async () => {
    if (refreshing) return
    setRefreshing(true)
    await fetchHistory()
    setTimeout(() => setRefreshing(false), 500)
  }, [fetchHistory, refreshing])
  
  // Touch handlers for pull to refresh
  const handleTouchStart = useCallback((e) => {
    const listEl = historyListRef.current
    if (listEl && listEl.scrollTop === 0) {
      touchStartY.current = e.touches[0].clientY
      isPulling.current = true
    }
  }, [])
  
  const handleTouchMove = useCallback((e) => {
    if (!isPulling.current || refreshing) return
    const diff = e.touches[0].clientY - touchStartY.current
    if (diff > 0 && diff < 150) {
      setPullProgress(Math.min(diff / 100, 1))
    }
    if (diff > 100 && !refreshing) {
      handleRefresh()
      isPulling.current = false
      setPullProgress(0)
    }
  }, [refreshing, handleRefresh])
  
  const handleTouchEnd = useCallback(() => {
    isPulling.current = false
    setPullProgress(0)
  }, [])
  
  return (
    <div className="history-view">
      <div className="view-header">
        <button className="back-btn" onClick={onBack}><BackIcon size={16} /> {t('common.back')}</button>
        <h2>{t('history.title')}</h2>
      </div>
      
      {/* Refresh button above transactions */}
      <div className="history-top-actions">
        <button className="history-refresh-btn" onClick={handleRefresh} disabled={refreshing}>
          <RefreshIcon size={18} />
          <span>{refreshing ? t('main.refreshing') : t('history.refresh')}</span>
        </button>
      </div>
      
      {/* Pull to refresh indicator */}
      {(pullProgress > 0 || refreshing) && (
        <div className="pull-refresh-indicator history-pull" style={{ opacity: refreshing ? 1 : pullProgress }}>
          {!refreshing && <RefreshIcon size={20} />}
          <span>{refreshing ? t('main.refreshing') : (pullProgress >= 1 ? t('main.releaseToRefresh') : t('main.pullToRefresh'))}</span>
        </div>
      )}
      
      {loading ? <div className="loading-spinner-small" /> : transactions.length === 0 ? (
        <div 
          className="empty-state"
          ref={historyListRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <p>{t('history.empty')}</p>
        </div>
      ) : (
        <div 
          className="tx-list"
          ref={historyListRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {transactions.map((tx) => (
            <a key={tx.signature} href={`https://solscan.io/tx/${tx.signature}`} target="_blank" rel="noopener noreferrer" className="tx-item">
              <div className={`tx-icon ${tx.type} ${tx.token === 'SOL' ? 'sol' : ''}`}>{tx.type === 'receive' ? <ReceiveIcon size={20} /> : <SendIcon size={20} />}</div>
              <div className="tx-details">
                <div className="tx-type">{tx.type === 'receive' ? t('history.received') : t('history.sent')} {tx.token}</div>
                <div className="tx-date">{tx.blockTime ? new Date(tx.blockTime * 1000).toLocaleDateString() : t('history.unknown')}</div>
              </div>
              <div className={`tx-amount ${tx.type}`}>{tx.type === 'receive' ? '+' : '-'}{tx.token === 'SOL' ? formatNumber(tx.amount, 4) : tx.token === 'USDT' ? formatNumber(tx.amount, 2) : formatH173K(tx.amount, h173kDecimals)} {tx.token}</div>
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

// ========== ESCROW VIEW ==========
function EscrowView({ connection, publicKey, balance, solBalance, price, toUSD, onBack, showToast, onRefresh, h173kDecimals, onOpenP2P }) {
  const { t } = useTranslation()
  const [subView, setSubView] = useState('list') // list, new, accept, detail, import
  const [contracts, setContracts] = useState([])
  const [selectedContract, setSelectedContract] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [sortMode, setSortMode] = useState('newest') // newest | oldest | open | amountDesc | amountAsc
  const [contractsMetadata, setContractsMetadata] = useState(() => {
    try {
      const stored = localStorage.getItem('h173k_contracts_metadata')
      return stored ? JSON.parse(stored) : {}
    } catch { return {} }
  })
  
  // Pull to refresh state
  const contractsListRef = useRef(null)
  const touchStartY = useRef(0)
  const isPulling = useRef(false)
  const [pullProgress, setPullProgress] = useState(0)
  
  // Create a wallet-like object for useEscrow
  const walletAdapter = useMemo(() => ({
    publicKey,
    signTransaction: (tx) => sessionWallet.signTransaction(tx),
    signAllTransactions: (txs) => sessionWallet.signAllTransactions(txs)
  }), [publicKey])
  
  const escrow = useEscrowProgram(connection, walletAdapter)
  
  // Use refs to avoid dependencies causing re-renders
  const escrowRef = useRef(escrow)
  escrowRef.current = escrow
  
  const contractsMetadataRef = useRef(contractsMetadata)
  contractsMetadataRef.current = contractsMetadata
  
  // Fetch contracts - stable function, no dependencies that cause loops
  const fetchContracts = useCallback(async () => {
    if (!publicKey) return
    
    // Read latest metadata from localStorage but do NOT overwrite React state yet
    // (overwriting here causes a race condition that drops freshly-saved names)
    let currentMeta = contractsMetadataRef.current
    try {
      const stored = localStorage.getItem('h173k_contracts_metadata')
      if (stored) {
        currentMeta = JSON.parse(stored)
        contractsMetadataRef.current = currentMeta
      }
    } catch { /* ignore */ }
    
    setLoading(true)
    try {
      const offers = await escrowRef.current.fetchAllUserOffers()
      // Filter out hidden contracts
      const visible = offers.filter(o => {
        const key = o.publicKey.toString()
        return !currentMeta[key]?.hidden
      })
      setContracts(visible)
      // Update state only after async work is done, with the consistent snapshot
      setContractsMetadata(currentMeta)
    } catch (err) {
      console.error('Fetch contracts error:', err)
    } finally {
      setLoading(false)
    }
  }, [publicKey])
  
  // Fetch only once on mount
  const hasFetchedRef = useRef(false)
  useEffect(() => {
    if (!hasFetchedRef.current) {
      hasFetchedRef.current = true
      fetchContracts()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  
  const saveMetadata = (key, data) => {
    const current = JSON.parse(localStorage.getItem('h173k_contracts_metadata') || '{}')
    const newMeta = { ...current, [key]: { ...current[key], ...data } }
    setContractsMetadata(newMeta)
    contractsMetadataRef.current = newMeta
    localStorage.setItem('h173k_contracts_metadata', JSON.stringify(newMeta))
  }
  
  const reloadMetadata = () => {
    try {
      const stored = localStorage.getItem('h173k_contracts_metadata')
      const newMeta = stored ? JSON.parse(stored) : {}
      setContractsMetadata(newMeta)
      contractsMetadataRef.current = newMeta // Update ref immediately for fetchContracts
    } catch { /* ignore */ }
  }
  
  // ----- Contract sorting -----
  // Recency signal: prefer user-action timestamps from metadata, then cache lastUpdated,
  // then fall back to the buyer nonce as a coarse monotonic proxy.
  const contractRecency = useCallback((c) => {
    const key = c.publicKey.toString()
    const m = contractsMetadata[key] || {}
    if (m.createdAt) return m.createdAt
    if (m.acceptedAt) return m.acceptedAt
    if (c._lastUpdated) return c._lastUpdated
    const n = c.nonce?.toNumber ? c.nonce.toNumber() : Number(c.nonce || 0)
    return n
  }, [contractsMetadata])

  const isOpenContract = (c) => {
    const s = parseOfferStatus(c.status)
    return s !== OfferStatus.Completed && s !== OfferStatus.Burned && s !== OfferStatus.Cancelled
  }

  const sortedContracts = useMemo(() => {
    const arr = [...contracts]
    switch (sortMode) {
      case 'oldest':
        arr.sort((a, b) => contractRecency(a) - contractRecency(b))
        break
      case 'open':
        arr.sort((a, b) => {
          const ao = isOpenContract(a) ? 0 : 1
          const bo = isOpenContract(b) ? 0 : 1
          if (ao !== bo) return ao - bo                    // open on top
          return contractRecency(b) - contractRecency(a)   // then newest first
        })
        break
      case 'amountDesc':
        arr.sort((a, b) => fromTokenAmount(b.amount) - fromTokenAmount(a.amount))
        break
      case 'amountAsc':
        arr.sort((a, b) => fromTokenAmount(a.amount) - fromTokenAmount(b.amount))
        break
      case 'newest':
      default:
        arr.sort((a, b) => contractRecency(b) - contractRecency(a))
        break
    }
    return arr
  }, [contracts, sortMode, contractRecency])

  // Handle manual refresh
  const handleRefresh = useCallback(async () => {
    if (refreshing) return
    setRefreshing(true)
    await fetchContracts()
    setTimeout(() => setRefreshing(false), 500)
  }, [fetchContracts, refreshing])
  
  // Touch handlers for pull to refresh
  const handleTouchStart = useCallback((e) => {
    // Check if we're at the top of the page
    if (window.scrollY === 0) {
      touchStartY.current = e.touches[0].clientY
      isPulling.current = true
    }
  }, [])
  
  const handleTouchMove = useCallback((e) => {
    if (!isPulling.current || refreshing) return
    const diff = e.touches[0].clientY - touchStartY.current
    if (diff > 0 && diff < 150) {
      setPullProgress(Math.min(diff / 100, 1))
    }
    if (diff > 100 && !refreshing) {
      handleRefresh()
      isPulling.current = false
      setPullProgress(0)
    }
  }, [refreshing, handleRefresh])
  
  const handleTouchEnd = useCallback(() => {
    isPulling.current = false
    setPullProgress(0)
  }, [])
  
  // Sub-views
  if (subView === 'new') {
    return (
      <NewContractView
        connection={connection} escrow={escrow} balance={balance} solBalance={solBalance} price={price} toUSD={toUSD}
        onBack={() => setSubView('list')} 
        showToast={showToast}
        onSuccess={(contractData) => {
          // Directly update state with new metadata to avoid race conditions
          const newMeta = { ...contractsMetadataRef.current, [contractData.offerPDA]: contractData.meta }
          setContractsMetadata(newMeta)
          contractsMetadataRef.current = newMeta
          localStorage.setItem('h173k_contracts_metadata', JSON.stringify(newMeta))
          showToast(t('escrow.created'), 'success')
          fetchContracts()
          setSubView('list')
        }}
        onRefresh={onRefresh}
        h173kDecimals={h173kDecimals}
      />
    )
  }
  
  if (subView === 'accept') {
    return (
      <AcceptContractView
        connection={connection} escrow={escrow} balance={balance} solBalance={solBalance} price={price} toUSD={toUSD}
        onBack={() => setSubView('list')}
        showToast={showToast}
        onSuccess={(contractData) => {
          // Directly update state with new metadata to avoid race conditions
          const newMeta = { ...contractsMetadata, [contractData.offerPDA]: contractData.meta }
          setContractsMetadata(newMeta)
          contractsMetadataRef.current = newMeta
          showToast(t('escrow.accepted'), 'success')
          fetchContracts()
          setSubView('list')
        }}
        onRefresh={onRefresh}
        h173kDecimals={h173kDecimals}
      />
    )
  }
  
  if (subView === 'import') {
    return (
      <ImportContractView
        escrow={escrow}
        onBack={() => setSubView('list')}
        showToast={showToast}
        onSuccess={(result) => {
          // Save metadata for imported contract
          const newMeta = { ...contractsMetadata }
          newMeta[result.publicKey.toString()] = {
            name: result.name,
            code: result.code,
            amount: result.amount,
            timestamp: Date.now(),
            importedAt: new Date().toISOString(),
            hidden: false // Restore if previously hidden
          }
          setContractsMetadata(newMeta)
          localStorage.setItem('h173k_contracts_metadata', JSON.stringify(newMeta))
          showToast(t('escrow.imported'), 'success')
          fetchContracts()
          setSubView('list')
        }}
        h173kDecimals={h173kDecimals}
      />
    )
  }
  
  if (subView === 'detail' && selectedContract) {
    return (
      <ContractDetailView
        connection={connection}
        contract={selectedContract}
        metadata={contractsMetadata[selectedContract.publicKey.toString()]}
        escrow={escrow}
        publicKey={publicKey}
        price={price}
        toUSD={toUSD}
        onBack={() => { setSubView('list'); setSelectedContract(null) }}
        showToast={showToast}
        onRefresh={fetchContracts}
        onSaveMetadata={(data) => saveMetadata(selectedContract.publicKey.toString(), data)}
        h173kDecimals={h173kDecimals}
      />
    )
  }
  
  // Contract list
  return (
    <div 
      className="escrow-view"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <div className="view-header">
        <button className="back-btn" onClick={onBack}><BackIcon size={16} /> {t('common.back')}</button>
        <h2>{t('escrow.title')}</h2>
      </div>
      
      <div className="escrow-actions">
        <button className="btn btn-action" onClick={() => setSubView('new')}>
          {t('escrow.newContract')}
        </button>
        <button className="btn" onClick={() => setSubView('accept')}>
          {t('escrow.acceptContract')}
        </button>
      </div>

      <button className="btn btn-p2p" onClick={onOpenP2P}>
        {t('escrow.p2pMarketplace')}
      </button>

      {/* Action buttons above contracts */}
      <div className="escrow-top-actions">
        <button className="escrow-action-btn refresh-action-btn" onClick={handleRefresh} disabled={refreshing}>
          <RefreshIcon size={18} />
          <span>{refreshing ? t('main.refreshing') : t('history.refresh')}</span>
        </button>
        <button className="escrow-action-btn" onClick={() => setSubView('import')}>
          <ImportIcon size={18} />
          <span>{t('escrow.importContract')}</span>
        </button>
      </div>
      
      {/* Pull to refresh indicator */}
      {(pullProgress > 0 || refreshing) && (
        <div className="pull-refresh-indicator escrow-pull" style={{ opacity: refreshing ? 1 : pullProgress }}>
          {!refreshing && <RefreshIcon size={20} />}
          <span>{refreshing ? t('main.refreshing') : (pullProgress >= 1 ? t('main.releaseToRefresh') : t('main.pullToRefresh'))}</span>
        </div>
      )}
      
      {!loading && contracts.length > 0 && (
        <div className="p2p-controls contracts-sort" style={{ marginBottom: 12 }}>
          <select
            className="p2p-mini-select"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value)}
            title={t('escrow.sortLabel')}
          >
            <option value="newest">{t('escrow.sortNewest')}</option>
            <option value="oldest">{t('escrow.sortOldest')}</option>
            <option value="open">{t('escrow.sortOpen')}</option>
            <option value="amountDesc">{t('escrow.sortAmountDesc')}</option>
            <option value="amountAsc">{t('escrow.sortAmountAsc')}</option>
          </select>
        </div>
      )}

      {loading ? (
        <div className="loading-spinner-small" />
      ) : contracts.length === 0 ? (
        <div className="empty-state">
          <p>{t('escrow.empty')}</p>
          <p className="empty-hint">{t('escrow.emptyHint')}</p>
        </div>
      ) : (
        <div className="contracts-list" ref={contractsListRef}>
          {sortedContracts.map((contract) => {
            const meta = contractsMetadata[contract.publicKey.toString()] || {}
            const status = contract._syncing
              ? { label: t('escrow.statusSyncing'), class: 'pending' }
              : getStatusInfo(contract.status, contract, publicKey)
            const amount = fromTokenAmount(contract.amount)
            
            return (
              <div 
                key={contract.publicKey.toString()} 
                className="contract-item"
                onClick={() => { setSelectedContract(contract); setSubView('detail') }}
              >
                <div className="contract-item-header">
                  <span className="contract-name">{meta.name || t('escrow.unnamed')}</span>
                  <span className={`contract-status ${status.class}`}>{status.label}</span>
                </div>
                <div className="contract-item-amount">
                  {formatH173K(amount, h173kDecimals)} h173k
                  {toUSD && <span className="contract-item-usd">{formatUSD(toUSD(amount))}</span>}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ========== NEW CONTRACT VIEW ==========
function NewContractView({ connection, escrow, balance, solBalance, price, toUSD, onBack, showToast, onSuccess, onRefresh, h173kDecimals }) {
  const { t } = useTranslation()
  const [amount, setAmount] = useState('')
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(false)
  const [createdCode, setCreatedCode] = useState(null)
  // Part B: h173k that the SOL auto-replenish swap is expected to consume, so the
  // amount/MAX/validation can reserve it. 0 until estimated (and on estimate failure).
  const [swapCostH173K, setSwapCostH173K] = useState(0)
  
  const { withAutoSOL, estimateAutoSOLCostH173K, loading: swapLoading } = useSwap(connection, sessionWallet)

  // Shared between the live estimate (Part B) and handleCreate (Part A) so both use
  // the exact same extra-SOL figure that withAutoSOL will be given.
  const computeExtraSOLNeeded = useCallback(async () => {
    const BUYER_INDEX_RENT  = 12166080 / 1e9  // 0.01216608 SOL — rent nowego buyerIndex PDA
    const ESCROW_VAULT_RENT = 0.00204          // ATA rent — escrowVault zawsze nowy (unikalny offerPDA)
    // createOffer also init's the `offer` PDA (8 disc + 4×32 pk + 3×8 u64 + 32 codeHash
    // + 1 status + 8 nonce + 3×1 bool = 204 B). Its rent is paid by the buyer and MUST be
    // reserved — otherwise the operation drains SOL below the swap-bootstrap floor and the
    // next operation gets stranded with no way to auto-convert h173k.
    const OFFER_ACCOUNT_SIZE = 204
    const OFFER_RENT_FALLBACK = 0.00231

    let buyerIndexRent = 0
    try {
      const [buyerIndexPDA] = getBuyerIndexPDA(sessionWallet.publicKey)
      const buyerIndexInfo = await connection.getAccountInfo(buyerIndexPDA)
      if (!buyerIndexInfo) buyerIndexRent = BUYER_INDEX_RENT
    } catch {
      buyerIndexRent = BUYER_INDEX_RENT
    }

    let offerRent = OFFER_RENT_FALLBACK
    try {
      const lamports = await connection.getMinimumBalanceForRentExemption(OFFER_ACCOUNT_SIZE)
      offerRent = lamports / LAMPORTS_PER_SOL
    } catch {
      offerRent = OFFER_RENT_FALLBACK
    }

    return buyerIndexRent + ESCROW_VAULT_RENT + offerRent
  }, [connection])

  // Part B: keep a live estimate of the h173k the auto-SOL top-up would spend, so the
  // UI can reserve it (MAX, hint, insufficient check). Read-only — triggers no swap.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const extra = await computeExtraSOLNeeded()
        const est = await estimateAutoSOLCostH173K(extra)
        if (cancelled) return
        setSwapCostH173K(est.estimateFailed ? 0 : (est.h173kForSwap || 0))
      } catch {
        if (!cancelled) setSwapCostH173K(0)
      }
    })()
    return () => { cancelled = true }
  }, [solBalance, balance, computeExtraSOLNeeded, estimateAutoSOLCostH173K])
  
const handleCreate = async () => {
  const numAmount = parseFloat(amount)
  if (!numAmount || numAmount <= 0) {
    showToast(t('main.enterValidAmount'), 'error')
    return
  }
  const requiredDeposit = numAmount * 2

  // Hard floor: the 2× deposit itself must fit. Exactly-equal balance is fine on-chain
  // (a transfer of the full balance succeeds), so only block when it strictly exceeds.
  if (requiredDeposit > balance) {
    showToast(t('newContract.errDeposit', { n: formatNumber(requiredDeposit) }), 'error')
    return
  }

  setLoading(true)
  try {
    const code = generateCode()

    // NOTE: sponsorAmt removed — referrer never receives SOL sponsorship.
    // Suma wszystkich kosztów SOL które createOffer poniesie z portfela twórcy
    const extraSOLNeeded = await computeExtraSOLNeeded()

    // Part A: ensure h173k covers BOTH the deposit AND the h173k the auto-SOL top-up
    // will spend, before any swap happens. Otherwise the swap eats into the balance
    // and createOffer later fails on-chain with less h173k than the deposit needs.
    const est = await estimateAutoSOLCostH173K(extraSOLNeeded)
    if (est.willSwap && !est.canSwap) {
      showToast(t('newContract.errNeedSolDeposit'), 'error')
      return
    }

    // The referral bonus is no longer part of the createOffer transaction — it is paid
    // separately, best-effort, AFTER the operation succeeds, and is skipped automatically
    // if it doesn't fit. So it can never block contract creation and is not counted here.
    // Only the deposit and any auto-SOL swap compete for h173k.
    const competingH173k = est.estimateFailed ? 0 : est.h173kForSwap
    if (requiredDeposit + competingH173k > balance) {
      const maxAmount = Math.max(0, (balance - competingH173k) / 2)
      showToast(t('newContract.errDepositPlusSwap', {
        dep: formatNumber(requiredDeposit),
        swap: formatNumber(competingH173k),
        total: formatNumber(requiredDeposit + competingH173k),
        have: formatNumber(balance),
        max: formatNumber(maxAmount),
      }), 'error')
      return
    }

    const result = await withAutoSOL(
      () => escrow.createOffer(numAmount, code, name, price),
      (swapInfo) => {
        if (swapInfo.status === 'swapping') {
          showToast(t('send.swappingH173kForSol'), 'info')
        } else if (swapInfo.status === 'swapped') {
          showToast(t('main.swappedForSol', { h: formatSmartNumber(swapInfo.h173kUsed), s: swapInfo.solReceived.toFixed(4) }), 'info')
          if (onRefresh) onRefresh()
        }
      },
      extraSOLNeeded
    )

    // Save metadata
    const meta = JSON.parse(localStorage.getItem('h173k_contracts_metadata') || '{}')
    const contractMeta = { name: name || t('newContract.defaultName'), code, createdAt: Date.now() }
    meta[result.offerPDA.toString()] = contractMeta
    localStorage.setItem('h173k_contracts_metadata', JSON.stringify(meta))

    setCreatedCode({ code, offerPDA: result.offerPDA.toString(), meta: contractMeta })
  } catch (err) {
    if (err.message.includes('Wallet is locked') || !sessionWallet.isUnlocked()) {
      showToast(t('common.sessionExpired'), 'error')
    } else {
      showToast(t('newContract.failedCreate', { msg: err.message }), 'error')
    }
  } finally {
    setLoading(false)
  }
}
  
  if (createdCode) {
    const handleCopyCode = async () => {
      const success = await copyToClipboard(createdCode.code)
      showToast(success ? t('newContract.codeCopied') : t('receive.copyFailed'), success ? 'success' : 'error')
    }
    
    return (
      <div className="new-contract-view">
        <div className="success-card">
          <div className="success-icon">✓</div>
          <h2>{t('newContract.successTitle')}</h2>
          <p>{t('newContract.shareCode')}</p>
          <div className="code-display" onClick={handleCopyCode}>
            <span className="code-text">{createdCode.code}</span>
            <span className="copy-hint">{t('newContract.tapToCopy')}</span>
          </div>
          <p className="code-warning">{t('newContract.codeWarning')}</p>
          <button className="btn btn-primary" onClick={() => onSuccess(createdCode)}>{t('common.done')}</button>
        </div>
      </div>
    )
  }
  
  const numAmount = parseFloat(amount) || 0
  const requiredDeposit = numAmount * 2
  // Part B: reserve the h173k the SOL auto-replenish will consume, so MAX/validation
  // never push the deposit past what remains after that swap.
  const maxContractAmount = Math.max(0, (balance - swapCostH173K) / 2)
  const requiredTotal = requiredDeposit + swapCostH173K
  const insufficientBalance = !!amount && numAmount > 0 && requiredTotal > balance
  const usdValue = toUSD && amount ? toUSD(numAmount) : null
  
  return (
    <div className="new-contract-view">
      <div className="view-header">
        <button className="back-btn" onClick={onBack}><BackIcon size={16} /> {t('common.back')}</button>
        <h2>{t('newContract.title')}</h2>
      </div>
      
      <div className="escrow-info-card">
        <p>{t('newContract.infoPre')} <strong>{t('newContract.infoBuyer')}</strong>{t('newContract.infoMid')} <strong>{t('newContract.infoBold')}</strong> {t('newContract.infoPost')}</p>
      </div>
      
      <div className="form-group">
        <label className="form-label">{t('newContract.nameLabel')}</label>
        <input 
          type="text" className="form-input" placeholder={t('newContract.namePlaceholder')}
          value={name} onChange={(e) => setName(e.target.value)} maxLength={50}
        />
      </div>
      
      <div className="form-group">
        <label className="form-label">{t('newContract.amountLabel')}</label>
        <div className="amount-input-wrapper">
          <input
            type="text" inputMode="decimal" autoComplete="off" onKeyDown={blockNonDecimalKeys} className="form-input" placeholder="0.00"
            value={amount} onChange={(e) => setAmount(normalizeDecimalInput(e.target.value))}
          />
          <button className="max-btn" onClick={() => setAmount(maxContractAmount.toFixed(2))}>MAX</button>
        </div>
        <div className="form-hint-row">
          <span className="form-hint">{t('newContract.available', { n: formatH173K(balance, h173kDecimals), max: formatH173K(maxContractAmount, h173kDecimals) })}</span>
          {usdValue && <span className="amount-usd-preview">{formatUSD(usdValue)}</span>}
        </div>
      </div>
      
      <div className={`deposit-preview${insufficientBalance ? ' deposit-preview--error' : ''}`}>
        <div className="deposit-row">
          <span>{t('newContract.yourDeposit')}</span>
          <span>{formatH173K(requiredDeposit, h173kDecimals)} h173k</span>
        </div>
        {swapCostH173K > 0 && (
          <div className="deposit-row">
            <span>{t('newContract.solReserve')}</span>
            <span>{formatH173K(swapCostH173K, h173kDecimals)} h173k</span>
          </div>
        )}
        <div className={`deposit-row total${insufficientBalance ? ' deposit-row--error' : ''}`}>
          <span>{t('newContract.requiredBalance')}</span>
          <span>{formatH173K(requiredTotal, h173kDecimals)} h173k</span>
        </div>
        {insufficientBalance && (
          <div className="deposit-row deposit-row--insufficient">
            <span>{t('newContract.insufficient')}</span>
            <span className="deposit-shortfall">−{formatH173K(requiredTotal - balance, h173kDecimals)} h173k</span>
          </div>
        )}
      </div>
      
      <button className="btn btn-primary btn-action" onClick={handleCreate} disabled={loading || swapLoading || !amount || insufficientBalance}>
        {loading ? (swapLoading ? t('send.swappingSol') : t('newContract.creating')) : t('newContract.createBtn')}
      </button>
    </div>
  )
}

// ========== ACCEPT CONTRACT VIEW ==========
function AcceptContractView({ connection, escrow, balance, solBalance, price, toUSD, onBack, showToast, onSuccess, onRefresh, h173kDecimals }) {
  const { t } = useTranslation()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(false)
  const [foundContract, setFoundContract] = useState(null)
  
  const { withAutoSOL, loading: swapLoading } = useSwap(connection, sessionWallet)
  
  const handleSearch = async () => {
    if (!code.trim()) {
      showToast(t('acceptContract.enterCode'), 'error')
      return
    }
    
    setLoading(true)
    try {
      const result = await escrow.findOfferByCode(code.trim())
      if (result) {
        setFoundContract(result)
      } else {
        showToast(t('acceptContract.notFound'), 'error')
      }
    } catch (err) {
      showToast(t('acceptContract.searchFailed', { msg: err.message }), 'error')
    } finally {
      setLoading(false)
    }
  }
  
  const handleAccept = async () => {
    if (!foundContract) return
    
    const amount = fromTokenAmount(foundContract.amount)
    
    if (amount > balance) {
      showToast(t('acceptContract.errDeposit', { n: formatNumber(amount) }), 'error')
      return
    }
    
    setLoading(true)
    try {
      // Check if sellerIndex account needs to be created — it costs rent on first accept.
      // Exact size confirmed from on-chain error: "need 12110400 lamports" → 0.0121104 SOL.
      const SELLER_INDEX_RENT = 12110400 / 1e9 // ~0.01211 SOL, derived from actual program error
      let sellerIndexRent = 0
      try {
        const [sellerIndexPDA] = getSellerIndexPDA(sessionWallet.publicKey)
        const sellerIndexInfo = await connection.getAccountInfo(sellerIndexPDA)
        if (!sellerIndexInfo) {
          sellerIndexRent = SELLER_INDEX_RENT
        }
      } catch {
        // Can't check — be conservative and assume account needs creation
        sellerIndexRent = SELLER_INDEX_RENT
      }

      // Use withAutoSOL wrapper - automatically handles SOL replenishment.
      // Pass sellerIndexRent as extraSOLNeeded so replenish target covers account creation cost.
      await withAutoSOL(
        () => escrow.acceptOffer(foundContract.publicKey, code.trim(), price),
        (swapInfo) => {
          if (swapInfo.status === 'swapping') {
            showToast(t('send.swappingH173kForSol'), 'info')
          } else if (swapInfo.status === 'swapped') {
            showToast(t('main.swappedForSol', { h: formatSmartNumber(swapInfo.h173kUsed), s: swapInfo.solReceived.toFixed(4) }), 'info')
            if (onRefresh) onRefresh()
          }
        },
        sellerIndexRent
      )
      
      // Save metadata
      const meta = JSON.parse(localStorage.getItem('h173k_contracts_metadata') || '{}')
      const contractMeta = { name: name || t('acceptContract.defaultName'), code: code.trim(), acceptedAt: Date.now() }
      meta[foundContract.publicKey.toString()] = contractMeta
      localStorage.setItem('h173k_contracts_metadata', JSON.stringify(meta))
      
      onSuccess({ offerPDA: foundContract.publicKey.toString(), meta: contractMeta })
    } catch (err) {
      // Check if wallet session expired
      if (err.message.includes('Wallet is locked') || !sessionWallet.isUnlocked()) {
        showToast(t('common.sessionExpired'), 'error')
      } else {
        showToast(t('acceptContract.failedAccept', { msg: err.message }), 'error')
      }
    } finally {
      setLoading(false)
    }
  }
  
  return (
    <div className="accept-contract-view">
      <div className="view-header">
        <button className="back-btn" onClick={onBack}><BackIcon size={16} /> {t('common.back')}</button>
        <h2>{t('acceptContract.title')}</h2>
      </div>
      
      <div className="escrow-info-card">
        <p>{t('acceptContract.infoPre')} <strong>{t('acceptContract.infoSeller')}</strong> {t('acceptContract.infoMid')} <strong>{t('acceptContract.infoBold')}</strong> {t('acceptContract.infoPost')}</p>
      </div>
      
      <div className="form-group">
        <label className="form-label">{t('acceptContract.codeLabel')}</label>
        <input 
          type="text" className="form-input" placeholder={t('acceptContract.codePlaceholder')}
          value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20}
        />
      </div>
      
      {!foundContract ? (
        <button className="btn btn-primary btn-action" onClick={handleSearch} disabled={loading || !code.trim()}>
          {loading ? t('acceptContract.searching') : t('acceptContract.findContract')}
        </button>
      ) : (
        <>
          <div className="found-contract-card">
            <div className="found-row">
              <span>{t('send.amount')}</span>
              <span>{formatH173K(fromTokenAmount(foundContract.amount), h173kDecimals)} h173k</span>
            </div>
            {toUSD && (
              <div className="found-row">
                <span>{t('acceptContract.value')}</span>
                <span>{formatUSD(toUSD(fromTokenAmount(foundContract.amount)))}</span>
              </div>
            )}
            <div className="found-row">
              <span>{t('acceptContract.yourDeposit')}</span>
              <span>{formatH173K(fromTokenAmount(foundContract.amount), h173kDecimals)} h173k</span>
            </div>
          </div>
          
          <div className="form-group">
            <label className="form-label">{t('newContract.nameLabel')}</label>
            <input 
              type="text" className="form-input" placeholder={t('newContract.namePlaceholder')}
              value={name} onChange={(e) => setName(e.target.value)} maxLength={50}
            />
          </div>
          
          <button className="btn btn-primary btn-action" onClick={handleAccept} disabled={loading || swapLoading}>
            {loading ? (swapLoading ? t('send.swappingSol') : t('acceptContract.accepting')) : t('acceptContract.acceptDeposit')}
          </button>
        </>
      )}
    </div>
  )
}

// ========== IMPORT CONTRACT VIEW ==========
function ImportContractView({ escrow, onBack, showToast, onSuccess, h173kDecimals }) {
  const { t } = useTranslation()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [foundContract, setFoundContract] = useState(null)
  
  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText()
      setCode(text.trim().toUpperCase())
      setError('')
    } catch (err) {
      showToast(t('importContract.clipboardFail'), 'error')
    }
  }
  
  const handleSearch = async () => {
    if (!code.trim()) {
      setError(t('importContract.errEnterCode'))
      return
    }
    
    setLoading(true)
    setError('')
    setFoundContract(null)
    
    try {
      // Use readOfferByCode if available, otherwise findOfferByCode.
      // persistToCache=false: searching must NOT add the contract to the list.
      const offer = await escrow.readOfferByCode ? 
        await escrow.readOfferByCode(code.trim(), false, false) : 
        await escrow.findOfferByCode(code.trim())
      
      if (!offer) {
        setError(t('importContract.errNotFound'))
        return
      }
      
      // Determine status
      const status = parseOfferStatus(offer.status)
      let statusLabel = 'unknown'
      if (status === OfferStatus.Completed) statusLabel = 'completed'
      else if (status === OfferStatus.Burned) statusLabel = 'burned'
      else if (status === OfferStatus.Cancelled) statusLabel = 'cancelled'
      else if (status === OfferStatus.Locked) statusLabel = 'ongoing'
      else if (status === OfferStatus.BuyerConfirmed || status === OfferStatus.SellerConfirmed) statusLabel = 'pending-release'
      else if (status === OfferStatus.PendingSeller) statusLabel = 'pending'
      
      setFoundContract({
        ...offer,
        statusLabel,
        isClosed: offer.isClosed || status === OfferStatus.Completed || status === OfferStatus.Burned || status === OfferStatus.Cancelled
      })
      
      // Auto-generate a name suggestion
      if (!name) {
        setName(t('importContract.importedName', { n: offer.nonce?.toString() || '?' }))
      }
    } catch (err) {
      console.error('Error searching for contract:', err)
      setError(err.message || t('importContract.errFindFailed'))
    } finally {
      setLoading(false)
    }
  }
  
  const handleImport = () => {
    if (!foundContract) return
    if (!name.trim()) {
      setError(t('importContract.errEnterName'))
      return
    }
    
    // Persist to cache now (on confirmation) so it appears on the list.
    if (escrow.cacheOffer) escrow.cacheOffer(foundContract)
    
    onSuccess({
      publicKey: foundContract.publicKey,
      name: name.trim(),
      code: code.trim(),
      amount: fromTokenAmount(foundContract.amount),
      isClosed: foundContract.isClosed,
      statusLabel: foundContract.statusLabel
    })
  }
  
  const amount = foundContract ? fromTokenAmount(foundContract.amount) : 0
  const statusInfo = foundContract ? getStatusInfo(foundContract.status) : null
  
  return (
    <div className="import-contract-view">
      <div className="view-header">
        <button className="back-btn" onClick={onBack}><BackIcon size={16} /> {t('common.back')}</button>
        <h2>{t('importContract.title')}</h2>
      </div>
      
      <div className="escrow-info-card">
        <p>{t('importContract.info')}</p>
      </div>
      
      <div className="form-group">
        <label className="form-label">{t('acceptContract.codeLabel')}</label>
        <div className="input-with-paste">
          <input 
            type="text" 
            className="form-input" 
            placeholder={t('acceptContract.codePlaceholder')}
            value={code} 
            onChange={(e) => {
              setCode(e.target.value.toUpperCase())
              setError('')
              setFoundContract(null)
            }} 
            maxLength={20}
          />
          <button type="button" className="paste-btn" onClick={handlePaste}>
            {t('importContract.paste')}
          </button>
        </div>
      </div>
      
      {error && <div className="error-message">{error}</div>}
      
      {!foundContract ? (
        <button className="btn btn-primary btn-action" onClick={handleSearch} disabled={loading || !code.trim()}>
          {loading ? t('acceptContract.searching') : t('acceptContract.findContract')}
        </button>
      ) : (
        <>
          <div className="found-contract-card">
            <div className="found-row">
              <span>{t('importContract.status')}</span>
              <span className={`contract-status ${statusInfo?.class}`}>{statusInfo?.label}</span>
            </div>
            <div className="found-row">
              <span>{t('send.amount')}</span>
              <span>{formatH173K(amount, h173kDecimals)} h173k</span>
            </div>
            {foundContract.isClosed && (
              <div className="found-row closed-note">
                <span>{t('importContract.closedNote')}</span>
              </div>
            )}
          </div>
          
          <div className="form-group">
            <label className="form-label">{t('importContract.nameLabel')}</label>
            <input 
              type="text" 
              className="form-input" 
              placeholder={t('importContract.namePlaceholder')}
              value={name} 
              onChange={(e) => {
                setName(e.target.value)
                setError('')
              }} 
              maxLength={50}
            />
          </div>
          
          <button className="btn btn-primary btn-action" onClick={handleImport} disabled={!name.trim()}>
            {t('importContract.importBtn')}
          </button>
        </>
      )}
    </div>
  )
}

// ========== CONTRACT DETAIL VIEW ==========
function ContractDetailView({ connection, contract, metadata, escrow, publicKey, price, toUSD, onBack, showToast, onRefresh, onSaveMetadata, h173kDecimals }) {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(false)
  const [showBurnConfirm, setShowBurnConfirm] = useState(false)
  const [burnCodeInput, setBurnCodeInput] = useState('')
  
  const { withAutoSOL, loading: swapLoading } = useSwap(connection, sessionWallet)
  
  const status = getStatusInfo(contract.status, contract, publicKey)
  const amount = fromTokenAmount(contract.amount)
  const buyerDeposit = fromTokenAmount(contract.buyerDeposit)
  const sellerDeposit = fromTokenAmount(contract.sellerDeposit)
  const isBuyer = contract.buyer.toString() === publicKey.toString()
  const isSeller = contract.seller && contract.seller.toString() !== '11111111111111111111111111111111' && contract.seller.toString() === publicKey.toString()
  
  // Check if contract is in terminal state (completed, burned, or cancelled)
  const statusValue = parseOfferStatus(contract.status)
  const isTerminal = statusValue === OfferStatus.Completed || 
                     statusValue === OfferStatus.Burned || 
                     statusValue === OfferStatus.Cancelled
  
  const handleRelease = async () => {
    setLoading(true)
    try {
      await withAutoSOL(
        () => escrow.releaseOffer(contract.publicKey, price),
        (swapInfo) => {
          if (swapInfo.status === 'swapped') {
            showToast(t('contractDetail.swappedShort', { h: formatSmartNumber(swapInfo.h173kUsed) }), 'info')
          }
        }
      )
      showToast(t('contractDetail.releaseToast'), 'success')
      onRefresh()
      onBack()
    } catch (err) {
      // Check if wallet session expired
      if (err.message.includes('Wallet is locked') || !sessionWallet.isUnlocked()) {
        showToast(t('common.sessionExpired'), 'error')
      } else {
        showToast(t('contractDetail.releaseFailed', { msg: err.message }), 'error')
      }
    } finally {
      setLoading(false)
    }
  }
  
  const handleCancel = async () => {
    setLoading(true)
    try {
      await withAutoSOL(
        () => escrow.cancelOffer(contract.publicKey, price),
        (swapInfo) => {
          if (swapInfo.status === 'swapped') {
            showToast(t('contractDetail.swappedShort', { h: formatSmartNumber(swapInfo.h173kUsed) }), 'info')
          }
        }
      )
      showToast(t('contractDetail.cancelledToast'), 'success')
      onRefresh()
      onBack()
    } catch (err) {
      // Check if wallet session expired
      if (err.message.includes('Wallet is locked') || !sessionWallet.isUnlocked()) {
        showToast(t('common.sessionExpired'), 'error')
      } else {
        showToast(t('contractDetail.cancelFailed', { msg: err.message }), 'error')
      }
    } finally {
      setLoading(false)
    }
  }
  
  const handleBurn = async () => {
    setLoading(true)
    try {
      await withAutoSOL(
        () => escrow.burnOffer(contract.publicKey, price),
        (swapInfo) => {
          if (swapInfo.status === 'swapped') {
            showToast(t('contractDetail.swappedShort', { h: formatSmartNumber(swapInfo.h173kUsed) }), 'info')
          }
        }
      )
      showToast(t('contractDetail.burnedToast'), 'success')
      onRefresh()
      onBack()
    } catch (err) {
      // Check if wallet session expired
      if (err.message.includes('Wallet is locked') || !sessionWallet.isUnlocked()) {
        showToast(t('common.sessionExpired'), 'error')
      } else {
        showToast(t('contractDetail.burnFailed', { msg: err.message }), 'error')
      }
    } finally {
      setLoading(false)
      setShowBurnConfirm(false)
      setBurnCodeInput('')
    }
  }
  
  const handleHideContract = () => {
    onSaveMetadata({ hidden: true })
    showToast(t('contractDetail.removedToast'), 'success')
    onRefresh() // Refresh the list to apply hidden filter
    onBack()
  }
  
  return (
    <div className="contract-detail-view">
      <div className="view-header">
        <button className="back-btn" onClick={onBack}><BackIcon size={16} /> {t('common.back')}</button>
        <h2>{metadata?.name || t('contractDetail.titleFallback')}</h2>
      </div>
      
      <div className="detail-card">
        <div className="detail-status">
          <span className={`status-badge ${status.class}`}>{status.label}</span>
        </div>
        
        <div className="detail-amount">
          {formatH173K(amount, h173kDecimals)} h173k
          {toUSD && <span className="detail-usd">{formatUSD(toUSD(amount))}</span>}
        </div>
        
        <div className="detail-row">
          <span>{t('contractDetail.yourRole')}</span>
          <span>{isBuyer ? t('contractDetail.buyer') : isSeller ? t('contractDetail.seller') : t('contractDetail.unknown')}</span>
        </div>
        
        <div className="detail-row">
          <span>{t('contractDetail.buyerDeposit')} <span className="deposit-note">{t('contractDetail.paymentDeposit')}</span></span>
          <span>{formatH173K(buyerDeposit, h173kDecimals)} h173k</span>
        </div>
        
        {sellerDeposit > 0 && (
          <div className="detail-row">
            <span>{t('contractDetail.sellerDeposit')} <span className="deposit-note">{t('contractDetail.depositOnly')}</span></span>
            <span>{formatH173K(sellerDeposit, h173kDecimals)} h173k</span>
          </div>
        )}
        
        <div className="detail-row code-row" onClick={async () => {
          if (metadata?.code) {
            const success = await copyToClipboard(metadata.code)
            showToast(success ? t('newContract.codeCopied') : t('receive.copyFailed'), success ? 'success' : 'error')
          } else {
            showToast(t('contractDetail.codeNotAvailable'), 'error')
          }
        }}>
          <span>{t('contractDetail.code')}</span>
          <span className="code-value">{metadata?.code || t('contractDetail.unavailable')} {metadata?.code && <CopyIcon size={14} />}</span>
        </div>
      </div>
      
      {/* Actions based on status */}
      <div className="detail-actions">
        {canCancelOffer(contract, publicKey) && (
          <button className="btn btn-secondary" onClick={handleCancel} disabled={loading || swapLoading}>
            {loading ? (swapLoading ? t('send.swappingSol') : t('contractDetail.cancelling')) : t('contractDetail.cancelContract')}
          </button>
        )}
        
        {canReleaseOffer(contract, publicKey) && (
          <button className="btn btn-primary btn-action" onClick={handleRelease} disabled={loading || swapLoading}>
            {loading ? (swapLoading ? t('send.swappingSol') : t('contractDetail.processing')) : t('contractDetail.confirmRelease')}
          </button>
        )}
        
        {/* Show confirmation status when user already confirmed */}
        {hasAlreadyConfirmed(contract, publicKey) && (
          <div className="release-confirmed-notice">
            <div className="confirmed-icon">✓</div>
            <div className="confirmed-text">
              <strong>{t('contractDetail.releaseConfirmedTitle')}</strong>
              <p>{t('contractDetail.releaseConfirmedText')}</p>
            </div>
          </div>
        )}
        
        {canBurnOffer(contract, publicKey) && (
          <>
            {!showBurnConfirm ? (
              <button className="btn btn-danger" onClick={() => setShowBurnConfirm(true)} disabled={loading || swapLoading}>
                {t('contractDetail.burnDeposits')}
              </button>
            ) : (
              <div className="burn-confirm">
                <p className="warning-text">{t('contractDetail.burnWarning')}</p>
                <p className="burn-code-instruction">{t('contractDetail.burnInstruction')}</p>
                <input
                  type="text"
                  className="form-input burn-code-input"
                  placeholder={t('contractDetail.burnPlaceholder')}
                  value={burnCodeInput}
                  onChange={(e) => setBurnCodeInput(e.target.value.toUpperCase())}
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck="false"
                />
                <div className="burn-actions">
                  <button className="btn" onClick={() => { setShowBurnConfirm(false); setBurnCodeInput('') }}>{t('common.cancel')}</button>
                  <button 
                    className="btn btn-danger" 
                    onClick={handleBurn} 
                    disabled={loading || swapLoading || !metadata?.code || burnCodeInput !== metadata.code}
                  >
                    {loading ? (swapLoading ? t('send.swappingSol') : t('contractDetail.burning')) : t('contractDetail.burnAll')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
        
        {isTerminal && (
          <button className="btn btn-secondary" onClick={handleHideContract}>
            {t('contractDetail.removeFromList')}
          </button>
        )}
      </div>
    </div>
  )
}

// ========== REFERRAL SECTION ==========
function ReferralSection({ publicKey, showToast }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const [showReferralInfo, setShowReferralInfo] = useState(false)
  
  const referrer = getReferrer()
  const referralLink = generateReferralLink(publicKey.toString())
  
  const handleCopyLink = async () => {
    const success = await copyToClipboard(referralLink)
    if (success) {
      setCopied(true)
      showToast(t('referral.linkCopied'), 'success')
      setTimeout(() => setCopied(false), 2000)
    } else {
      showToast(t('referral.copyFail'), 'error')
    }
  }
  
  return (
    <div className="settings-section">
      <h3>{t('referral.title')}</h3>
      
      <div className="referral-link-section">
        <p className="referral-description">{t('referral.description')}</p>
        
        <div className="referral-link-box" onClick={handleCopyLink}>
          <span className="referral-link-text">{referralLink}</span>
          <span className="copy-icon">{copied ? '✓' : <CopyIcon size={16} />}</span>
        </div>
        
        <button className="btn btn-secondary referral-copy-btn" onClick={handleCopyLink}>
          {copied ? t('common.copied') : t('referral.copyLink')}
        </button>
      </div>
      
      {referrer && (
        <div className="referral-info">
          <div className="settings-item">
            <span>{t('referral.referredBy')}</span>
            <span className="address-small">{shortenAddress(referrer)}</span>
          </div>
          <p className="referral-note">{t('referral.note')}</p>
        </div>
      )}
      
      <button className="referral-info-btn" onClick={() => setShowReferralInfo(!showReferralInfo)}>
        {showReferralInfo ? t('referral.hide') : t('referral.learnMore')}
      </button>
      
      {showReferralInfo && (
        <div className="referral-details">
          <p><strong>{t('referral.howItWorks')}</strong></p>
          <ul>
            <li>{t('referral.point1')}</li>
            <li>{t('referral.point2')}</li>
            <li>{t('referral.point3')}</li>
            <li>{t('referral.point4')}</li>
          </ul>
        </div>
      )}
    </div>
  )
}

// ========== SPONSOR ACCOUNTS TOGGLE ==========
function SponsorAccountsToggle({ showToast }) {
  const { t } = useTranslation()
  const [enabled, setEnabled] = useState(() => getSponsorAccounts())

  const handleToggle = () => {
    const next = !enabled
    saveSponsorAccounts(next)
    setEnabled(next)
    showToast(next ? t('sponsor.enabledToast') : t('sponsor.disabledToast'), 'info')
  }

  return (
    <div className="settings-item" onClick={handleToggle} style={{ cursor: 'pointer' }}>
      <div>
        <div>{t('sponsor.label')}</div>
        <div style={{ fontSize: '12px', opacity: 0.6, marginTop: '2px' }}>
          {t('sponsor.desc')}
        </div>
      </div>
      <span className={`badge ${enabled ? 'enabled' : ''}`}>{enabled ? t('common.on') : t('common.off')}</span>
    </div>
  )
}

// ========== LOCK ON LEAVING THE APP ==========
// On (default): leaving the app locks the wallet at once and the PIN / biometrics is
// asked for on return. Off: only the "Auto-lock after" time locks it.
function LockOnLeaveToggle({ showToast }) {
  const { t } = useTranslation()
  const [enabled, setEnabled] = useState(() => getLockOnLeave())

  const handleToggle = () => {
    const next = !enabled
    saveLockOnLeave(next)
    setEnabled(next)
    showToast(next ? t('settings.lockOnLeaveOnToast') : t('settings.lockOnLeaveOffToast'), 'info')
  }

  return (
    <div className="settings-item" onClick={handleToggle} style={{ cursor: 'pointer' }}>
      <div>
        <div>{t('settings.lockOnLeave')}</div>
        <div style={{ fontSize: '12px', opacity: 0.6, marginTop: '2px' }}>
          {enabled ? t('settings.lockOnLeaveDescOn') : t('settings.lockOnLeaveDescOff')}
        </div>
      </div>
      <span className={`badge ${enabled ? 'enabled' : ''}`}>{enabled ? t('common.on') : t('common.off')}</span>
    </div>
  )
}

// ========== NOTIFICATION SETTINGS ==========
// Only wallet-level notifications live here. Everything that belongs to the
// messenger — message fees, group rules, sorting, scanning — now has its own
// "Messenger settings" screen, reachable from the conversation list.
function NotificationSettings({ showToast }) {
  const { t } = useTranslation()
  const [notif, setNotif] = useState(() => getNotificationsEnabled())
  const [txNotif, setTxNotif] = useState(() => getTxNotificationsEnabled())

  // Ensure the platform allows notifications, prompting if needed. Returns true if granted.
  const ensurePermission = async () => {
    if (typeof Notification === 'undefined') {
      showToast(t('notifications.notSupported'), 'error')
      return false
    }
    let perm = Notification.permission
    if (perm === 'default') {
      try { perm = await Notification.requestPermission() } catch { perm = 'denied' }
    }
    if (perm !== 'granted') {
      showToast(t('notifications.permissionDenied'), 'error')
      return false
    }
    return true
  }

  const toggleNotif = async () => {
    if (!notif) {
      if (!(await ensurePermission())) { setNotificationsEnabled(false); setNotif(false); return }
      setNotificationsEnabled(true); setNotif(true)
      showToast(t('notifications.msgEnabled'), 'success')
    } else {
      setNotificationsEnabled(false); setNotif(false)
      showToast(t('notifications.msgDisabled'), 'info')
    }
  }

  const toggleTxNotif = async () => {
    if (!txNotif) {
      if (!(await ensurePermission())) { setTxNotificationsEnabled(false); setTxNotif(false); return }
      setTxNotificationsEnabled(true); setTxNotif(true)
      showToast(t('notifications.txEnabled'), 'success')
    } else {
      setTxNotificationsEnabled(false); setTxNotif(false)
      showToast(t('notifications.txDisabled'), 'info')
    }
  }

  return (
    <>
      <div className="settings-section">
        <h3>{t('notifications.title')}</h3>
        <div className="settings-item" onClick={toggleTxNotif} style={{ cursor: 'pointer' }}>
          <div>
            <div>{t('notifications.incomingTx')}</div>
            <div style={{ fontSize: '12px', opacity: 0.6, marginTop: '2px' }}>
              {t('notifications.incomingTxDesc')}
            </div>
          </div>
          <span className={`badge ${txNotif ? 'enabled' : ''}`}>{txNotif ? t('common.on') : t('common.off')}</span>
        </div>
        <div className="settings-item" onClick={toggleNotif} style={{ cursor: 'pointer' }}>
          <div>
            <div>{t('notifications.newMessages')}</div>
            <div style={{ fontSize: '12px', opacity: 0.6, marginTop: '2px' }}>
              {t('notifications.newMessagesDesc')}
            </div>
          </div>
          <span className={`badge ${notif ? 'enabled' : ''}`}>{notif ? t('common.on') : t('common.off')}</span>
        </div>
      </div>

      <div className="settings-section">
        <h3>{t('messengerSettings.title')}</h3>
        <div className="settings-item" style={{ display: 'block' }}>
          <div style={{ fontSize: '13px', opacity: 0.7, lineHeight: 1.5 }}>
            {t('messengerSettings.movedNotice')}
          </div>
        </div>
      </div>
    </>
  )
}

// ========== REPLENISH NOW BUTTON ==========
// Separate component so it can call useSwap as a hook
function ReplenishNowButton({ connection, solBalance, showToast }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const { swapForSOL, loading } = useSwap(connection, sessionWallet)

  const handleReplenish = async () => {
    const settings = getReplenishSettings()
    const neededSOL = Math.max(0, settings.replenishTo - solBalance)
    if (neededSOL <= 0) {
      showToast(t('replenish.alreadySufficient'), 'info')
      return
    }
    setBusy(true)
    try {
      const result = await swapForSOL(neededSOL)
      if (result?.skipped) {
        showToast(t('replenish.alreadySufficient'), 'info')
      } else {
        showToast(t('replenish.replenishOk', { n: result.solReceived.toFixed(4) }), 'success')
      }
    } catch (err) {
      const msg = err.message.replace(/^NO_H173K:|^NO_SOL:/, '')
      showToast(t('replenish.replenishError', { msg }), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      className="btn btn-primary btn-action"
      onClick={handleReplenish}
      disabled={busy || loading}
      style={{ width: '100%' }}
    >
      {busy || loading ? t('replenish.swappingNow') : t('replenish.replenishNow')}
    </button>
  )
}

// ========== USDT WITHDRAWAL PRICE-IMPACT GUARD ==========
// Stops a "Send as USDT" withdrawal whose price impact would exceed the configured
// ceiling. On by default at 1%. The toggle switches the check off entirely; the
// slider (and the paired numeric field) sets the ceiling.
function UsdtPriceImpactSettings({ showToast }) {
  const { t } = useTranslation()
  const [guard, setGuard] = useState(() => getUsdtPriceImpactGuard())
  // Kept as text so the field can be cleared/typed into freely; committed on blur.
  const [pctText, setPctText] = useState(() => String(getUsdtPriceImpactGuard().maxPct))

  const persist = (next) => {
    saveUsdtPriceImpactGuard(next)
    setGuard(next)
  }

  const toggle = () => {
    const next = { ...guard, enabled: !guard.enabled }
    persist(next)
    showToast(next.enabled ? t('usdtImpact.enabledToast') : t('usdtImpact.disabledToast'), 'info')
  }

  // Slider drags update live without spamming a toast.
  const onSlide = (value) => {
    const pct = clampUsdtPriceImpactPct(parseFloat(value))
    setPctText(String(pct))
    persist({ ...guard, maxPct: pct })
  }

  // Typed values are only clamped + persisted once the field loses focus.
  const commitText = () => {
    const pct = clampUsdtPriceImpactPct(pctText)
    setPctText(String(pct))
    persist({ ...guard, maxPct: pct })
    showToast(t('usdtImpact.limitSet', { n: formatNumber(pct, 2) }), 'success')
  }

  return (
    <div className="settings-section">
      <h3>{t('usdtImpact.title')}</h3>

      <div className="settings-item" onClick={toggle} style={{ cursor: 'pointer' }}>
        <div>
          <div>{t('usdtImpact.label')}</div>
          <div style={{ fontSize: '12px', opacity: 0.6, marginTop: '2px' }}>
            {t('usdtImpact.desc')}
          </div>
        </div>
        <span className={`badge ${guard.enabled ? 'enabled' : ''}`}>
          {guard.enabled ? t('common.on') : t('common.off')}
        </span>
      </div>

      <div className={`settings-item impact-limit-row${guard.enabled ? '' : ' impact-limit-row--off'}`} style={{ display: 'block' }}>
        <div className="impact-limit-head">
          <span>{t('usdtImpact.maxImpact')}</span>
          <span className="impact-limit-field">
            <input
              className="autolock-input"
              type="text"
              inputMode="decimal"
              value={pctText}
              disabled={!guard.enabled}
              onChange={(e) => setPctText(e.target.value.replace(/[^\d.,]/g, '').replace(',', '.'))}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              onBlur={commitText}
            />
            <span className="autolock-unit">%</span>
          </span>
        </div>
        <input
          className="impact-slider"
          type="range"
          min={MIN_USDT_PRICE_IMPACT_PCT}
          max={MAX_USDT_PRICE_IMPACT_PCT}
          step={USDT_PRICE_IMPACT_STEP}
          value={guard.maxPct}
          disabled={!guard.enabled}
          onChange={(e) => onSlide(e.target.value)}
        />
        <div className="impact-slider-scale">
          <span>{formatNumber(MIN_USDT_PRICE_IMPACT_PCT, 1)}%</span>
          <span>{formatNumber(MAX_USDT_PRICE_IMPACT_PCT, 0)}%</span>
        </div>
        <div className="form-hint">
          {guard.enabled
            ? t('usdtImpact.hintOn', { n: formatNumber(guard.maxPct, 2) })
            : t('usdtImpact.hintOff')}
        </div>
      </div>
    </div>
  )
}

// ========== P2P SETTINGS SECTION (only visible once onboarded) ==========
function P2PSettingsSection({ showToast }) {
  const { t } = useTranslation()
  const initial = getP2PProfile()
  const [nickname, setNickname] = useState(initial?.nickname || '')
  if (!initial) return null // hidden until the user has used P2P at least once

  const save = () => {
    const n = nickname.trim()
    if (!n) { showToast(t('p2pSettings.emptyNick'), 'error'); return }
    if (n.length > 32) { showToast(t('p2pSettings.tooLong'), 'error'); return }
    const current = getP2PProfile() || initial
    saveP2PProfile({ ...current, nickname: n })
    showToast(t('p2pSettings.saved'), 'success')
  }

  return (
    <div className="settings-section">
      <h3>{t('p2pSettings.title')}</h3>
      <div className="form-group" style={{ marginBottom: 12 }}>
        <label className="form-label">{t('p2pSettings.nickname')}</label>
        <input className="form-input" maxLength={32} value={nickname} onChange={(e) => setNickname(e.target.value)} />
      </div>
      <button className="btn btn-secondary" onClick={save}>{t('p2pSettings.saveNickname')}</button>
    </div>
  )
}

// ========== SETTINGS VIEW ==========
function SettingsView({ connection, publicKey, solBalance, onBack, showToast, onDeleteWallet, onRpcChange, onDecimalsChange }) {
  const { t, language, setLanguage, languages } = useTranslation()
  const [showBackup, setShowBackup] = useState(false)
  const [showDelete, setShowDelete] = useState(false)
  const [showBiometricSetup, setShowBiometricSetup] = useState(false)
  const [showChangePIN, setShowChangePIN] = useState(false)
  const [showRpcSettings, setShowRpcSettings] = useState(false)
  const [showReplenishSettings, setShowReplenishSettings] = useState(false)
  const [replenishForm, setReplenishForm] = useState(() => getReplenishSettings())

  const [pin, setPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmNewPin, setConfirmNewPin] = useState('')
  const [mnemonic, setMnemonic] = useState('')
  const [biometricAvailable, setBiometricAvailable] = useState(false)
  const [biometricEnabled, setBiometricEnabled] = useState(false)
  const [loading, setLoading] = useState(false)
  const [rpcUrl, setRpcUrl] = useState(getRpcEndpoint())
  const [validatingRpc, setValidatingRpc] = useState(false)
  const [h173kDecimals, setH173kDecimals] = useState(() => getH173KDecimals())
  const [autoLock, setAutoLock] = useState(() => String(getAutoLockSeconds()))
  
  useEffect(() => {
    const check = async () => { 
      const s = await checkBiometricSupport()
      setBiometricAvailable(s)
      setBiometricEnabled(isBiometricSetup()) 
    }
    check()
  }, [])
  
  const handleSaveRpc = async () => {
    if (!rpcUrl.trim()) {
      showToast(t('rpc.urlRequired'), 'error')
      return
    }
    
    setValidatingRpc(true)
    
    try {
      const isValid = await validateRpcEndpoint(rpcUrl.trim())
      if (!isValid) {
        showToast(t('rpc.invalidEndpoint'), 'error')
        setValidatingRpc(false)
        return
      }
      
      saveRpcEndpoint(rpcUrl.trim())
      showToast(t('rpc.updated'), 'success')
      setShowRpcSettings(false)
      
      // Trigger reconnect
      if (onRpcChange) {
        onRpcChange()
      }
    } catch (err) {
      showToast(t('rpc.validateFail'), 'error')
    } finally {
      setValidatingRpc(false)
    }
  }
  
  const handleShowBackup = () => {
    try { verifyPIN(pin); const p = `${pin}_h173k_wallet_v1`; const phrase = exportMnemonic(p); setMnemonic(phrase); setShowBackup(true) }
    catch (err) { showToast(err.message, 'error') }
    setPin('')
  }
  
  const handleChangePIN = () => {
    if (newPin.length !== 6) {
      showToast(t('changePin.mustBe6'), 'error')
      return
    }
    if (newPin !== confirmNewPin) {
      showToast(t('changePin.mismatch'), 'error')
      return
    }
    try {
      verifyPIN(pin)
      const oldPassword = `${pin}_h173k_wallet_v1`
      const newPassword = `${newPin}_h173k_wallet_v1`
      // Re-encrypt wallet with new PIN
      const phrase = exportMnemonic(oldPassword)
      setupPIN(newPin)
      // Re-store wallet with new password
      storeEncryptedWallet(phrase, newPassword)
      sessionWallet.lock()
      sessionWallet.unlock(newPassword)
      // If biometric is enabled, update it too
      if (biometricEnabled) {
        setupBiometric(newPassword)
      }
      showToast(t('changePin.changed'), 'success')
      setShowChangePIN(false)
      setPin('')
      setNewPin('')
      setConfirmNewPin('')
    } catch (err) {
      showToast(err.message, 'error')
    }
  }
  
  const handleToggleBiometric = async () => {
    if (biometricEnabled) {
      // Disable biometric
      removeBiometric()
      setBiometricEnabled(false)
      showToast(t('biometric.disabledToast'), 'success')
    } else {
      // Need PIN to enable biometric
      setShowBiometricSetup(true)
    }
  }
  
  const handleEnableBiometric = async () => {
    if (pin.length < 4) {
      showToast(t('biometric.enterPin'), 'error')
      return
    }
    
    setLoading(true)
    try {
      verifyPIN(pin)
      const walletPassword = `${pin}_h173k_wallet_v1`
      await setupBiometric(walletPassword)
      setBiometricEnabled(true)
      setShowBiometricSetup(false)
      setPin('')
      showToast(t('biometric.enabledToast'), 'success')
    } catch (err) {
      showToast(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }
  
  const handleDeleteWallet = () => { try { verifyPIN(pin); onDeleteWallet() } catch (err) { showToast(err.message, 'error') } }
  
  // Replenish SOL settings sub-view
  if (showReplenishSettings) {
    const handleSaveReplenish = () => {
      const replenishTo = parseFloat(replenishForm.replenishTo)
      const swapFeeSol = parseFloat(replenishForm.swapFeeSol)

      if (isNaN(swapFeeSol) || swapFeeSol < MIN_SWAP_PRIORITY_FEE) { showToast(t('replenish.minSwapFee', { n: MIN_SWAP_PRIORITY_FEE }), 'error'); return }
      if (isNaN(replenishTo) || replenishTo < MIN_REPLENISH_TO) { showToast(t('replenish.minReplenishTo', { n: MIN_REPLENISH_TO }), 'error'); return }

      saveReplenishSettings({ replenishTo, swapFeeSol })
      showToast(t('replenish.savedToast'), 'success')
    }

    return (
      <div className="settings-view">
        <div className="view-header">
          <button className="back-btn" onClick={() => { setShowReplenishSettings(false); setReplenishForm(getReplenishSettings()) }}><BackIcon size={16} /> {t('common.back')}</button>
          <h2>{t('replenish.title')}</h2>
        </div>

        <div className="settings-section">
          <h3>{t('replenish.settingsTitle')}</h3>
          <div className="form-group">
            <label className="form-label">{t('replenish.replenishToLabel')}</label>
            <input
              type="text" inputMode="decimal" autoComplete="off" onKeyDown={blockNonDecimalKeys}
              className="form-input"
              placeholder={DEFAULT_REPLENISH_SETTINGS.replenishTo}
              value={replenishForm.replenishTo}
              onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setReplenishForm(f => ({ ...f, replenishTo: v })) }}
            />
            <span className="form-hint">{t('replenish.replenishToHint', { min: MIN_REPLENISH_TO })}</span>
          </div>
          <div className="form-group">
            <label className="form-label">{t('replenish.swapFeeLabel')}</label>
            <input
              type="text" inputMode="decimal" autoComplete="off" onKeyDown={blockNonDecimalKeys}
              className="form-input"
              placeholder={DEFAULT_REPLENISH_SETTINGS.swapFeeSol}
              value={replenishForm.swapFeeSol}
              onChange={(e) => { const v = normalizeDecimalInput(e.target.value); setReplenishForm(f => ({ ...f, swapFeeSol: v })) }}
            />
            <span className="form-hint">{t('replenish.swapFeeHint', { min: MIN_SWAP_PRIORITY_FEE })}</span>
          </div>

          <button
            className="btn btn-primary"
            onClick={handleSaveReplenish}
            style={{ marginTop: '16px' }}
          >
            {t('replenish.saveSettings')}
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => setReplenishForm({ ...DEFAULT_REPLENISH_SETTINGS })}
            style={{ marginTop: '12px', width: '100%' }}
          >
            {t('replenish.resetDefaults')}
          </button>
        </div>

        <div className="settings-section">
          <h3>{t('replenish.manualTitle')}</h3>
          <div className="settings-item">
            <span>{t('replenish.currentBalance')}</span>
            <span>{formatNumber(solBalance, 4)} SOL</span>
          </div>
          <p style={{ fontSize: '13px', opacity: 0.7, margin: '8px 0 16px' }}>
            {t('replenish.manualDesc')}
          </p>
          <ReplenishNowButton
            connection={connection}
            solBalance={solBalance}
            showToast={showToast}
          />
        </div>
      </div>
    )
  }

  // RPC settings view
  if (showRpcSettings) {
    return (
      <div className="settings-view">
        <div className="view-header">
          <button className="back-btn" onClick={() => { setShowRpcSettings(false); setRpcUrl(getRpcEndpoint()) }}><BackIcon size={16} /> {t('common.back')}</button>
          <h2>{t('rpc.title')}</h2>
        </div>
        <div className="settings-section">
          <div className="form-group">
            <label className="form-label">{t('rpc.urlLabel')}</label>
            <div className="input-with-action">
              <input
                type="text"
                className="form-input"
                placeholder={t('onboarding.rpcPlaceholder')}
                value={rpcUrl}
                onChange={(e) => setRpcUrl(e.target.value)}
                autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              />
              <button
                type="button"
                className="input-action-btn"
                onClick={async () => {
                  const ok = await copyToClipboard(rpcUrl.trim())
                  showToast(ok ? t('rpc.urlCopied') : t('receive.copyFailed'), ok ? 'success' : 'error')
                }}
                disabled={!rpcUrl.trim()}
                aria-label={t('rpc.copyUrl')}
                title={t('rpc.copyUrl')}
              ><CopyIcon /></button>
            </div>
            <span className="form-hint">{t('onboarding.rpcHint')}</span>
          </div>
          <button 
            className="btn btn-primary" 
            onClick={handleSaveRpc} 
            disabled={validatingRpc || !rpcUrl.trim()}
            style={{ marginTop: '16px' }}
          >
            {validatingRpc ? t('onboarding.validating') : t('rpc.saveRpc')}
          </button>
          <button 
            className="btn btn-secondary" 
            onClick={() => setRpcUrl(DEFAULT_RPC_ENDPOINT)}
            style={{ marginTop: '12px', width: '100%' }}
          >
            {t('rpc.resetDefault')}
          </button>
        </div>
      </div>
    )
  }
  
  // Change PIN view
  if (showChangePIN) {
    return (
      <div className="settings-view">
        <div className="view-header">
          <button className="back-btn" onClick={() => { setShowChangePIN(false); setPin(''); setNewPin(''); setConfirmNewPin('') }}><BackIcon size={16} /> {t('common.back')}</button>
          <h2>{t('changePin.title')}</h2>
        </div>
        <div className="settings-section">
          <div className="form-group">
            <label className="form-label">{t('changePin.currentPin')}</label>
            <input 
              type="password" 
              className="form-input pin-input" 
              placeholder="••••••" 
              value={pin} 
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} 
              inputMode="numeric" 
            />
          </div>
          <div className="form-group">
            <label className="form-label">{t('changePin.newPin')}</label>
            <input 
              type="password" 
              className="form-input pin-input" 
              placeholder="••••••" 
              value={newPin} 
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))} 
              inputMode="numeric" 
            />
          </div>
          <div className="form-group">
            <label className="form-label">{t('changePin.confirmNewPin')}</label>
            <input 
              type="password" 
              className="form-input pin-input" 
              placeholder="••••••" 
              value={confirmNewPin} 
              onChange={(e) => setConfirmNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))} 
              inputMode="numeric" 
            />
          </div>
          <button 
            className="btn btn-primary" 
            onClick={handleChangePIN} 
            disabled={pin.length !== 6 || newPin.length !== 6 || confirmNewPin.length !== 6}
            style={{ marginTop: '16px' }}
          >
            {t('changePin.title')}
          </button>
        </div>
      </div>
    )
  }
  
  // Biometric setup view
  if (showBiometricSetup) {
    return (
      <div className="settings-view">
        <div className="view-header">
          <button className="back-btn" onClick={() => { setShowBiometricSetup(false); setPin('') }}><BackIcon size={16} /> {t('common.back')}</button>
          <h2>{t('biometric.title')}</h2>
        </div>
        <div className="settings-section">
          <p style={{ marginBottom: '16px', opacity: 0.8 }}>{t('biometric.enterToEnable')}</p>
          <input 
            type="password" 
            className="form-input pin-input" 
            placeholder={t('common.pinPlaceholder')} 
            value={pin} 
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} 
            inputMode="numeric" 
          />
          <button 
            className="btn btn-primary" 
            onClick={handleEnableBiometric} 
            disabled={loading || pin.length !== 6}
            style={{ marginTop: '16px' }}
          >
            {loading ? t('biometric.settingUp') : t('biometric.enableBtn')}
          </button>
        </div>
      </div>
    )
  }
  
  return (
    <div className="settings-view">
      <div className="view-header"><button className="back-btn" onClick={onBack}><BackIcon size={16} /> {t('common.back')}</button><h2>{t('settings.title')}</h2></div>
      
      {!showBackup ? (
        <div className="settings-section">
          <h3>{t('settings.security')}</h3>
          <div className="settings-item" onClick={() => setShowBackup(true)}><span>{t('settings.backupPhrase')}</span><span className="arrow"><ChevronRightIcon /></span></div>
          <div className="settings-item" onClick={() => setShowChangePIN(true)}><span>{t('settings.changePin')}</span><span className="arrow"><ChevronRightIcon /></span></div>
          {biometricAvailable && (
            <div className="settings-item" onClick={handleToggleBiometric}>
              <span>{t('settings.biometric')}</span>
              <span className={`badge ${biometricEnabled ? 'enabled' : ''}`}>{biometricEnabled ? t('common.enabled') : t('common.disabled')}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="backup-section">
          {!mnemonic ? (
            <>
              <p>{t('settings.enterPinForPhrase')}</p>
              <input type="password" className="form-input pin-input" placeholder={t('common.pinPlaceholder')} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" />
              <div className="backup-actions">
                <button className="btn btn-primary" onClick={handleShowBackup}>{t('settings.revealPhrase')}</button>
                <button className="btn" onClick={() => setShowBackup(false)}>{t('common.cancel')}</button>
              </div>
            </>
          ) : (
            <><div className="mnemonic-words">{mnemonic.split(' ').map((word, i) => <div key={i} className="mnemonic-word"><span className="word-number">{i + 1}</span><span className="word-text">{word}</span></div>)}</div><button className="btn" onClick={() => { setMnemonic(''); setShowBackup(false) }}>{t('common.done')}</button></>
          )}
        </div>
      )}
      
      <div className="settings-section">
        <h3>{t('settings.wallet')}</h3>
        <div className="settings-item">
          <span>{t('settings.address')}</span>
          <span className="address-small">{shortenAddress(publicKey.toString())}</span>
        </div>
      </div>
      
      <ReferralSection publicKey={publicKey} showToast={showToast} />

      <P2PSettingsSection showToast={showToast} />
      
      <div className="settings-section">
        <h3>{t('settings.network')}</h3>
        <div className="settings-item">
          <span>{t('settings.network')}</span>
          <span>{t('settings.solanaMainnet')}</span>
        </div>
        <div className="settings-item" onClick={() => setShowRpcSettings(true)}>
          <span>{t('settings.rpcEndpoint')}</span>
          <span className="arrow"><ChevronRightIcon /></span>
        </div>
        <div className="settings-item" onClick={() => setShowReplenishSettings(true)}>
          <span>{t('settings.replenishSol')}</span>
          <span className="arrow"><ChevronRightIcon /></span>
        </div>
      </div>

      <div className="settings-section">
        <h3>{t('settings.display')}</h3>
        <div className="settings-item">
          <span>{t('settings.decimalPlaces')}</span>
          <div className="decimal-picker">
            {[0, 2, 4, 6, 8, 9].map(d => (
              <button
                key={d}
                className={`decimal-btn${h173kDecimals === d ? ' active' : ''}`}
                onClick={() => { setH173kDecimals(d); saveH173KDecimals(d); if (onDecimalsChange) onDecimalsChange(d); showToast(t('settings.decimalsSet', { n: d }), 'success') }}
              >{d}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="settings-section">
        <h3>{t('settings.language')}</h3>
        <p className="language-description">{t('settings.languageDescription')}</p>
        <div className="language-list">
          {languages.map((lang) => (
            <div
              key={lang.code}
              className={`settings-item language-item${language === lang.code ? ' active' : ''}`}
              onClick={() => setLanguage(lang.code)}
              style={{ cursor: 'pointer' }}
            >
              <span>{lang.nativeName}</span>
              {language === lang.code && <span className="badge enabled">✓</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="settings-section">
        <h3>{t('settings.sending')}</h3>
        <SponsorAccountsToggle showToast={showToast} />
      </div>

      <UsdtPriceImpactSettings showToast={showToast} />
      
      <div className="settings-section">
        <h3>{t('settings.security')}</h3>
        <div className="settings-item autolock-row">
          <span>{t('settings.autoLockAfter')}</span>
          <span className="autolock-field">
            <input className="autolock-input" type="text" inputMode="numeric" value={autoLock}
              onChange={(e) => setAutoLock(e.target.value.replace(/[^\d]/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.currentTarget.blur(); return }
                if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  e.preventDefault()
                  const cur = parseInt(autoLock, 10) || 0
                  const next = Math.min(86400, Math.max(30, cur + (e.key === 'ArrowUp' ? 1 : -1)))
                  setAutoLock(String(next))
                }
              }}
              onBlur={() => {
                let s = parseInt(autoLock, 10)
                if (!Number.isFinite(s)) s = DEFAULT_AUTO_LOCK_SECONDS
                s = Math.min(86400, Math.max(30, s))
                setAutoLock(String(s))
                saveAutoLockSeconds(s)
                sessionWallet.setAutoLockMinutes(s / 60)
                showToast(t('settings.autoLockUpdated'), 'success')
              }} />
            <span className="autolock-unit">{t('settings.seconds')}</span>
          </span>
        </div>
        <LockOnLeaveToggle showToast={showToast} />
      </div>

      <NotificationSettings showToast={showToast} />

      <div className="settings-section danger">
        <h3>{t('settings.dangerZone')}</h3>
        {!showDelete ? <button className="btn btn-danger" onClick={() => setShowDelete(true)}>{t('settings.deleteWallet')}</button> : (
          <div className="delete-confirm">
            <p className="warning-text">{t('settings.deleteWarning')}</p>
            <input type="password" className="form-input pin-input" placeholder={t('common.pinPlaceholder')} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" />
            <div className="delete-actions"><button className="btn" onClick={() => { setShowDelete(false); setPin('') }}>{t('common.cancel')}</button><button className="btn btn-danger" onClick={handleDeleteWallet} disabled={pin.length !== 6}>{t('settings.deleteForever')}</button></div>
          </div>
        )}
      </div>

      <div className="settings-section"><h3>{t('settings.about')}</h3><div className="settings-item"><span>{t('settings.version')}</span><span>{APP_VERSION}</span></div></div>
    </div>
  )
}

// ========== ICONS ==========
function SettingsIcon() {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
}

function LockIcon() {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
}

function EnvelopeIcon({ size = 24 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></svg>
}

function SendIcon({ size = 24 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" /></svg>
}

function ReceiveIcon({ size = 24 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><polyline points="19 12 12 19 5 12" /></svg>
}

function EscrowIcon({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <defs>
        <linearGradient id="madGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#EA6A4E" />
          <stop offset="100%" stopColor="#F5A623" />
        </linearGradient>
      </defs>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="url(#madGrad)" />
    </svg>
  )
}

function HistoryIcon({ size = 24 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
}

function RefreshIcon({ size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" /></svg>
}

function CopyIcon({ size = 16 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
}

function ScanIcon({ size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M23 19a2 2 0 0 1-2 2h-4" /><path d="M23 5a2 2 0 0 0-2-2h-4" /><path d="M1 19a2 2 0 0 0 2 2h4" /><path d="M1 5a2 2 0 0 1 2-2h4" /><line x1="1" y1="12" x2="23" y2="12" /></svg>
}

function BackIcon({ size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" /></svg>
}

function EyeIcon({ size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
}

function EyeOffIcon({ size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-2.6 3.5" /><path d="M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /><line x1="2" y1="2" x2="22" y2="22" /></svg>
}

function ChevronRightIcon({ size = 16 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
}

function ImportIcon({ size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
}

export default App
