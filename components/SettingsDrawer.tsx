'use client';

import { useEffect, useRef, useState } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import {
  exportLegalOfficeBackupFile,
  importLegalOfficeBackupFile,
  clearOfficeDataFromLocalStorage,
  clearPendingOfficeChanges,
} from '@/lib/storage';
import { signOut, changePassword } from '@/lib/officeAuth';
import { clearOfficeToken } from '@/lib/officeToken';
import { clearOfficeBilling } from '@/lib/officeBilling';
import {
  loadSavedLegalOfficeDirectoryHandle,
  pickAndSaveDirectory,
  resetLegalOfficeDataFolder,
} from '@/lib/disk';
import { isFileSystemAccessAvailable } from '@/lib/dropbox';
import { getDeviceRole, setDeviceRole, type DeviceRole } from '@/lib/device';
import { availableFontsForLang, pick } from '@/lib/translations';
import { DropboxConnectModal } from './DropboxConnectModal';
import { WhatsAppConnectModal } from './WhatsAppConnectModal';
import { ProspectBotModal } from './ProspectBotModal';
import { useIsOperatorOffice } from '@/hooks/useIsOperatorOffice';
import { useLoginEmail } from '@/hooks/useIsAdminUser';
import { Modal } from './Modal';
import type { FontSize, Lang, Theme } from '@/types';

/**
 * Settings drawer. Port of settingsPanelHtml (source line 3828) + the
 * various v179/v180/v181/v202/v211/v212 settings drawer behaviors — all
 * collapsed into a single React modal here, since the original drawer was a
 * fixed-position panel anchored to the gear button and the vNNN scripts only
 * existed to keep it stable across re-renders. In React the panel re-renders
 * cleanly on every state change so the drawer-stability patches aren't needed.
 *
 * Wired into Topbar (home tab) and into MobileNav (settings entry) at the
 * end of Stage 4c-3.
 */
export function SettingsDrawer() {
  const { state, dispatch, loadBackup } = useAppState();
  const { t, settingsText, lang } = useT();
  const modalStack = useModalStack();
  const isOperatorOffice = useIsOperatorOffice();
  const accountEmail = useLoginEmail();
  const fileRef = useRef<HTMLInputElement>(null);

  const close = () => modalStack.close(modalStack.topId() ?? 0);

  const fonts = availableFontsForLang(lang);

  // --- Document save location -------------------------------------------
  // On desktop the app writes each document into a local folder that the
  // Dropbox desktop app then syncs to the cloud. The chosen folder is stored
  // as a File System Access handle in IndexedDB and reused silently, so the
  // only way to point it at a DIFFERENT location (or fix a stale one after the
  // folder was moved/renamed) is to re-pick or reset it here.
  const fsaAvailable = isFileSystemAccessAvailable();
  // Per-device role: the office computer (local disk) vs a remote phone/laptop
  // (Dropbox cloud only). Stored per-device in localStorage.
  const [deviceRole, setDeviceRoleState] = useState<DeviceRole>('remote');
  useEffect(() => {
    setDeviceRoleState(getDeviceRole());
  }, []);
  const applyDeviceRole = (role: DeviceRole) => {
    setDeviceRole(role);
    setDeviceRoleState(role);
  };
  const [docFolderName, setDocFolderName] = useState('');
  useEffect(() => {
    if (!fsaAvailable) return;
    let cancelled = false;
    loadSavedLegalOfficeDirectoryHandle()
      .then((h) => {
        if (!cancelled) setDocFolderName(h?.name || '');
      })
      .catch(() => {
        /* no saved handle yet */
      });
    return () => {
      cancelled = true;
    };
  }, [fsaAvailable]);

  const onChooseDocFolder = async () => {
    try {
      const handle = await pickAndSaveDirectory(lang);
      setDocFolderName(handle.name || '');
      window.alert(
        settingsText(
          `תיקיית שמירת המסמכים עודכנה: "${handle.name}". מסמכים חדשים יישמרו כאן ויסונכרנו ל-Dropbox דרך אפליקציית שולחן העבודה.`,
          `تم تحديث مجلد حفظ المستندات: "${handle.name}". المستندات الجديدة ستُحفظ هنا وتُزامَن مع Dropbox عبر تطبيق سطح المكتب.`,
          `Document folder updated: "${handle.name}". New documents will be saved here and synced to Dropbox through the desktop app.`,
        ),
      );
    } catch {
      /* picker cancelled — leave the current folder as-is */
    }
  };

  const onResetDocFolder = async () => {
    await resetLegalOfficeDataFolder();
    setDocFolderName('');
    window.alert(
      settingsText(
        'תיקיית שמירת המסמכים אופסה. בשמירת המסמך הבא תתבקש לבחור את התיקייה הנכונה מחדש.',
        'تمت إعادة ضبط مجلد حفظ المستندات. عند حفظ المستند التالي سيُطلب منك اختيار المجلد الصحيح من جديد.',
        'The document folder was reset. The next time you save a document you will be asked to choose the correct folder again.',
      ),
    );
  };

  const onExport = () => {
    exportLegalOfficeBackupFile(state);
  };
  const onImportClick = () => fileRef.current?.click();
  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = await importLegalOfficeBackupFile(file);
      loadBackup(data);
      window.alert(
        settingsText(
          'הגיבוי יובא בהצלחה, כולל שם וכתובת המשרד.',
          'تم استيراد النسخة الاحتياطية بنجاح، بما في ذلك اسم المكتب وعنوانه.',
          'The backup was imported successfully, including the office name and address.',
        ),
      );
    } catch (err) {
      console.error(err);
      window.alert(
        settingsText(
          'ייבוא הגיבוי נכשל. ודא שמדובר בקובץ JSON תקין של המערכת.',
          'فشل استيراد النسخة الاحتياطية. تأكد أنه ملف JSON صالح خاص بالنظام.',
          'Importing the backup failed. Make sure it is a valid JSON file from this system.',
        ),
      );
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // --- Logout -----------------------------------------------------------
  // End the office session: clear the Better Auth session + local bearer
  // token, wipe cached case data, then reload back to the login screen.
  const [loggingOut, setLoggingOut] = useState(false);
  const onLogout = async () => {
    const ok = window.confirm(
      settingsText(
        'להתנתק מהמערכת? תוחזר למסך ההתחברות.',
        'تسجيل الخروج من النظام؟ ستعود إلى شاشة تسجيل الدخول.',
        'Sign out of the system? You will be returned to the sign-in screen.',
      ),
    );
    if (!ok) return;
    setLoggingOut(true);
    try {
      await signOut();
    } catch {
      /* even if the network sign-out fails, drop the local session below */
    }
    clearOfficeToken();
    // The next office to sign in on this device must not inherit the previous
    // one's subscription banner.
    clearOfficeBilling();
    clearOfficeDataFromLocalStorage();
    // Unsent changes cannot be sent any more (the session is gone) and must not
    // be sent by whoever signs in next.
    clearPendingOfficeChanges();
    window.location.reload();
  };

  return (
    <Modal onClose={close} boxClassName="settings-modal-box" hideBackBtn>
      <h2 style={{ margin: 0, textAlign: 'center', padding: '0 48px' }}>
        {t('settings')}
      </h2>

      {/* Office name + address */}
      <Section
        title={settingsText('שם וכתובת משרד', 'اسم وعنوان المكتب', 'Office name and address')}
        icon="fa-gear"
        pillClass="gear"
      >
        <div className="settings-field clean-office-field">
          <label htmlFor="officeNameCleanInput">
            {settingsText('שם המשרד', 'اسم المكتب', 'Office name')}
          </label>
          <input
            id="officeNameCleanInput"
            className="clean-office-input"
            type="text"
            value={state.officeName}
            placeholder={t('firmName')}
            autoComplete="off"
            onChange={(e) => dispatch({ type: 'SET_OFFICE_NAME', name: e.target.value })}
          />
        </div>
        <div className="settings-field clean-office-field">
          <label htmlFor="officeAddressCleanInput">
            {settingsText('כתובת המשרד', 'عنوان المكتب', 'Office address')}
          </label>
          <input
            id="officeAddressCleanInput"
            className="clean-office-input"
            type="text"
            value={state.officeAddress}
            placeholder={
              pick(lang, 'הסורג 2, ירושלים', 'السورج 2، القدس', 'HaSoreg 2, Jerusalem')
            }
            autoComplete="off"
            onChange={(e) =>
              dispatch({ type: 'SET_OFFICE_ADDRESS', address: e.target.value })
            }
          />
        </div>
        {/* The address the account registered with: shown, not edited here. */}
        {accountEmail && (
          <div className="settings-field clean-office-field">
            <label htmlFor="officeLoginEmailInput">
              {settingsText('דוא"ל ההרשמה למערכת', 'بريد التسجيل في النظام', 'Registration e-mail')}
            </label>
            <input
              id="officeLoginEmailInput"
              className="office-login-email"
              type="text"
              dir="ltr"
              value={accountEmail}
              readOnly
              disabled
              tabIndex={-1}
              aria-readonly="true"
              title={settingsText('הכתובת שבה נרשם החשבון. אינה ניתנת לשינוי כאן.', 'العنوان الذي سُجّل به الحساب. لا يمكن تغييره هنا.', 'The address the account was registered with. It cannot be changed here.')}
            />
          </div>
        )}
        <div className="settings-save-hint">
          {settingsText(
            'השינוי נשמר אוטומטית ומופיע ליד הלוגו.',
            'يتم حفظ التغيير تلقائياً ويظهر بجانب الشعار.',
            'The change is saved automatically and appears next to the logo.',
          )}
        </div>
      </Section>

      {/* Home-screen design */}
      <Section
        title={settingsText('עיצוב מסך ראשי', 'تصميم الشاشة الرئيسية', 'Home screen design')}
        icon="fa-table-cells-large"
        pillClass="home-style"
      >
        <div className="settings-actions">
          <button
            type="button"
            className={
              'mini-btn' + (state.homeStyle === 'modern' ? ' active' : '')
            }
            data-settings-home-style="modern"
            onClick={() => dispatch({ type: 'SET_HOME_STYLE', style: 'modern' })}
          >
            {settingsText('עיצוב מודרני', 'تصميم حديث', 'Modern design')}
          </button>
          <button
            type="button"
            className={
              'mini-btn' + (state.homeStyle === 'classic' ? ' active' : '')
            }
            data-settings-home-style="classic"
            onClick={() => dispatch({ type: 'SET_HOME_STYLE', style: 'classic' })}
          >
            {settingsText('עיצוב קלאסי', 'تصميم كلاسيكي', 'Classic design')}
          </button>
          <button
            type="button"
            className={
              'mini-btn' + (state.homeStyle === 'minimalist' ? ' active' : '')
            }
            data-settings-home-style="minimalist"
            onClick={() =>
              dispatch({ type: 'SET_HOME_STYLE', style: 'minimalist' })
            }
          >
            {settingsText('עיצוב מינימליסטי', 'تصميم مبسّط', 'Minimalist design')}
          </button>
        </div>
        <div className="settings-save-hint">
          {settingsText(
            'עיצוב קלאסי מציג את הכרטיסים כריבועים סימטריים שלא חופפים את "אירועים קרובים" שבמרכז.',
            'التصميم الكلاسيكي يعرض البطاقات كمربعات متماثلة لا تتداخل مع زر "مواعيد قريبة" في الوسط.',
            'The classic design shows the cards as symmetrical squares that do not overlap "Upcoming events" in the centre.',
          )}
        </div>
      </Section>

      {/* Language */}
      <Section title={t('language')} icon="fa-globe" pillClass="lang">
        <div className="settings-actions">
          {(['he', 'ar', 'en'] as Lang[]).map((l) => (
            <button
              key={l}
              type="button"
              className={'mini-btn' + (state.currentLang === l ? ' active' : '')}
              data-settings-lang={l}
              onClick={() => dispatch({ type: 'SET_LANG', lang: l })}
            >
              {l === 'he' ? 'עברית' : l === 'ar' ? 'العربية' : 'English'}
            </button>
          ))}
        </div>
      </Section>

      {/* WhatsApp — each office connects its OWN number. The operator keeps
          its original setup (Vercel credentials), so it isn't offered here. */}
      {!isOperatorOffice && (
        <Section title="WhatsApp" icon="fa-comments" pillClass="lang">
          <div className="settings-actions">
            <button
              type="button"
              className="mini-btn"
              onClick={() => modalStack.open(<WhatsAppConnectModal />)}
            >
              {settingsText('חיבור מספר WhatsApp של המשרד', 'ربط رقم WhatsApp الخاص بالمكتب', 'Connect the office\'s WhatsApp number')}
            </button>
            <button
              type="button"
              className="mini-btn"
              onClick={() => modalStack.open(<ProspectBotModal />)}
            >
              {settingsText('שיחה אוטומטית עם פונים שאינם לקוחות', 'محادثة آلية مع متوجّهين ليسوا موكّلين', 'Automatic conversation with enquirers who are not clients')}
            </button>
          </div>
          <div className="settings-save-hint">
            {settingsText(
              'הודעות הלקוחות יגיעו למסך התקשורת, תוכל לענות מתוך המערכת, והודעות קוליות יתומללו לטקסט.',
              'تصل رسائل الموكلين إلى شاشة التواصل، وتردّ من داخل النظام، وتُفرَّغ الرسائل الصوتية إلى نص.',
              'Client messages will arrive on the communication screen, you can reply from within the system, and voice messages will be transcribed to text.',
            )}
          </div>
        </Section>
      )}

      {/* Theme */}
      <Section title={t('theme')} icon="fa-sun" pillClass="theme">
        <div className="settings-actions">
          {(['light', 'dark', 'professional'] as Theme[]).map((th) => (
            <button
              key={th}
              type="button"
              className={'mini-btn' + (state.currentTheme === th ? ' active' : '')}
              data-settings-theme={th}
              onClick={() => dispatch({ type: 'SET_THEME', theme: th })}
            >
              {t(th)}
            </button>
          ))}
        </div>
      </Section>

      {/* Font family + size */}
      <Section
        title={`${t('fontFamily')} / ${settingsText('גודל גופן', 'حجم الخط', 'Font size')}`}
        icon="fa-text-height"
        pillClass="font"
      >
        <div className="settings-field">
          <label>{t('fontFamily')}</label>
          <select
            className="settings-font-select"
            data-settings-font-family
            aria-label={t('fontFamily')}
            value={state.currentFontFamily || fonts[0].id}
            onChange={(e) =>
              dispatch({ type: 'SET_FONT_FAMILY', family: e.target.value })
            }
          >
            {fonts.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
        <div className="settings-field">
          <label>{settingsText('גודל גופן', 'حجم الخط', 'Font size')}</label>
          <div className="settings-actions">
            {(['small', 'normal', 'large'] as FontSize[]).map((sz) => (
              <button
                key={sz}
                type="button"
                className={
                  'mini-btn' + (state.currentFontSize === sz ? ' active' : '')
                }
                data-settings-font={sz}
                onClick={() => dispatch({ type: 'SET_FONT_SIZE', size: sz })}
              >
                {sz === 'small'
                  ? settingsText('קטן', 'صغير', 'Small')
                  : sz === 'normal'
                    ? settingsText('רגיל', 'عادي', 'Normal')
                    : settingsText('גדול', 'كبير', 'Large')}
              </button>
            ))}
          </div>
        </div>
      </Section>

      {/* Upcoming-event alerts */}
      <Section
        title={settingsText(
          'התראות פגישות קרובות',
          'تنبيهات المواعيد القريبة',
          'Upcoming meeting alerts',
        )}
        icon="far fa-bell"
        pillClass="alerts"
      >
        <div className="settings-actions">
          <button
            type="button"
            className={'mini-btn' + (state.showUpcomingHome ? ' active' : '')}
            data-settings-upcoming="on"
            onClick={() => dispatch({ type: 'SET_SHOW_UPCOMING', show: true })}
          >
            {settingsText('הצג', 'عرض', 'Show')}
          </button>
          <button
            type="button"
            className={'mini-btn' + (!state.showUpcomingHome ? ' active' : '')}
            data-settings-upcoming="off"
            onClick={() => dispatch({ type: 'SET_SHOW_UPCOMING', show: false })}
          >
            {settingsText('כבה', 'إيقاف', 'Off')}
          </button>
        </div>
        <div className="settings-save-hint">
          {settingsText(
            'בחירה זו מציגה או מסתירה את כפתור אירועים קרובים במסך הראשי.',
            'هذا الخيار يظهر أو يخفي زر الأحداث القريبة في الشاشة الرئيسية.',
            'This option shows or hides the upcoming events button on the home screen.',
          )}
        </div>
      </Section>

      {/* Backup */}
      <Section
        title={settingsText(
          'גיבוי ושחזור נתונים',
          'نسخ احتياطي واستعادة البيانات',
          'Data backup and restore',
        )}
        icon="fa-file-arrow-down"
        pillClass="backup"
      >
        <div className="settings-actions">
          <button
            type="button"
            className="mini-btn"
            data-backup-export
            onClick={onExport}
          >
            {settingsText('ייצוא גיבוי', 'تصدير نسخة احتياطية', 'Export backup')}
          </button>
          <button
            type="button"
            className="mini-btn"
            data-backup-import
            onClick={onImportClick}
          >
            {settingsText('ייבוא גיבוי', 'استيراد نسخة احتياطية', 'Import backup')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            data-backup-file-input
            hidden
            onChange={onImportFile}
          />
        </div>
        <div className="settings-save-hint">
          {settingsText(
            'הגיבוי כולל גם את שם המשרד, כתובת המשרד, שפה, תצוגה וגופן.',
            'تشمل النسخة الاحتياطية أيضاً اسم المكتب، عنوان المكتب، اللغة، العرض والخط.',
            'The backup also includes the office name, office address, language, display and font.',
          )}
        </div>
      </Section>

      {/* Device role — office computer (local disk) vs remote phone/laptop
       *  (Dropbox cloud only). Per-device, controls how documents open + save. */}
      <Section
        title={settingsText('סוג המכשיר', 'نوع الجهاز', 'Device type')}
        icon="fa-laptop-mobile"
        pillClass="docs"
      >
        <div className="settings-actions">
          <button
            type="button"
            className={'mini-btn' + (deviceRole === 'office' ? ' active' : '')}
            aria-pressed={deviceRole === 'office'}
            onClick={() => applyDeviceRole('office')}
          >
            <i className="fas fa-building" style={{ marginInlineEnd: 6 }} />
            {settingsText('מחשב המשרד', 'حاسوب المكتب', 'Office computer')}
          </button>
          <button
            type="button"
            className={'mini-btn' + (deviceRole === 'remote' ? ' active' : '')}
            aria-pressed={deviceRole === 'remote'}
            onClick={() => applyDeviceRole('remote')}
          >
            <i className="fas fa-mobile-screen-button" style={{ marginInlineEnd: 6 }} />
            {settingsText('מכשיר נייד / מרוחק', 'جهاز محمول / بعيد', 'Mobile / remote device')}
          </button>
        </div>
        <div className="settings-save-hint">
          {deviceRole === 'office'
            ? settingsText(
                'מחשב המשרד הראשי: מסמכים נשמרים לתיקיית התיוק המקומית (שמסתנכרנת ל-Dropbox), ונפתחים מהעותק המקומי או מהענן.',
                'حاسوب المكتب الرئيسي: تُحفظ المستندات في مجلد الحفظ المحلي (المتزامن مع Dropbox)، وتُفتح من النسخة المحلية أو من السحابة.',
                'Main office computer: documents are saved to the local filing folder (which syncs to Dropbox), and open from the local copy or from the cloud.',
              )
            : settingsText(
                'מכשיר נייד/מרוחק (טלפון או מחשב נייד): הדיסק המקומי לא ייגע. פתיחת מסמך מורידה אותו מ-Dropbox ומציגה תצוגה מקדימה עם הורדה, והעלאת מסמך נשלחת ל-Dropbox ותתויק בתיק — משם היא מסתנכרנת למחשב המשרד.',
                'جهاز محمول/بعيد (هاتف أو حاسوب محمول): لا يُمَسّ القرص المحلي. فتح المستند يُنزّله من Dropbox ويعرض معاينة مع إمكانية التنزيل، ورفع المستند يُرسَل إلى Dropbox ويُحفظ في الملف — ومنه يتزامن إلى حاسوب المكتب.',
                'Mobile/remote device (phone or laptop): the local disk is not touched. Opening a document downloads it from Dropbox and shows a preview with a download option, and an uploaded document is sent to Dropbox and filed in the case — from there it syncs to the office computer.',
              )}
        </div>
      </Section>

      {/* Document save location (local folder synced to Dropbox / Dropbox API) */}
      <Section
        title={settingsText('מיקום שמירת מסמכים', 'موقع حفظ المستندات', 'Document save location')}
        icon="fa-folder-tree"
        pillClass="docs"
      >
        {fsaAvailable && deviceRole === 'office' ? (
          <>
            <div className="settings-save-hint">
              {docFolderName
                ? settingsText(
                    `התיקייה הנוכחית: "${docFolderName}"`,
                    `المجلد الحالي: "${docFolderName}"`,
                    `Current folder: "${docFolderName}"`,
                  )
                : settingsText(
                    'לא נבחרה תיקייה עדיין.',
                    'لم يتم اختيار مجلد بعد.',
                    'No folder has been chosen yet.',
                  )}
            </div>
            <div className="settings-actions">
              <button
                type="button"
                className="mini-btn"
                data-doc-folder-choose
                onClick={onChooseDocFolder}
              >
                {settingsText('בחר / שנה תיקייה', 'اختر / غيّر المجلد', 'Choose / change folder')}
              </button>
              <button
                type="button"
                className="mini-btn"
                data-doc-folder-reset
                onClick={onResetDocFolder}
              >
                {settingsText('אפס תיקייה', 'إعادة ضبط المجلد', 'Reset folder')}
              </button>
            </div>
            <div className="settings-save-hint">
              {settingsText(
                'בחר את התיקייה שבתוך Dropbox (למשל Dropbox/Clients) כדי שכל מסמך יישמר שם ויסונכרן אוטומטית לענן. "אפס תיקייה" מוחק את הבחירה כך שבשמירה הבאה תתבקש לבחור מחדש.',
                'اختر المجلد داخل Dropbox (مثل Dropbox/Clients) ليُحفظ كل مستند هناك ويُزامَن تلقائياً إلى السحابة. "إعادة ضبط المجلد" يمسح الاختيار فيُطلب منك اختياره من جديد عند الحفظ التالي.',
                'Choose the folder inside Dropbox (for example Dropbox/Clients) so that every document is saved there and synced to the cloud automatically. "Reset folder" clears the choice, so you will be asked to choose again on the next save.',
              )}
            </div>
          </>
        ) : (
          <>
            <div className="settings-save-hint">
              {settingsText(
                'במכשיר זה המסמכים נשמרים ישירות ל-Dropbox. פתח את הגדרות Dropbox כדי להתחבר או לשנות את תיקיית השמירה.',
                'على هذا الجهاز تُحفظ المستندات مباشرة إلى Dropbox. افتح إعدادات Dropbox للاتصال أو لتغيير مجلد الحفظ.',
                'On this device documents are saved directly to Dropbox. Open the Dropbox settings to connect or to change the save folder.',
              )}
            </div>
            <div className="settings-actions">
              <button
                type="button"
                className="mini-btn"
                data-doc-folder-dropbox
                onClick={() => modalStack.open(<DropboxConnectModal />)}
              >
                {settingsText('הגדרות Dropbox / שנה תיקייה', 'إعدادات Dropbox / تغيير المجلد', 'Dropbox settings / change folder')}
              </button>
            </div>
          </>
        )}
      </Section>

      {/* Change password */}
      <ChangePasswordSection settingsText={settingsText} />

      {/* Account — sign out of this office */}
      <Section
        title={settingsText('חשבון', 'الحساب', 'Account')}
        icon="fa-right-from-bracket"
        pillClass="logout"
      >
        <div className="settings-actions">
          <button
            type="button"
            className="mini-btn"
            onClick={onLogout}
            disabled={loggingOut}
            style={{ color: '#be123c', borderColor: '#fecdd3' }}
          >
            <i className="fas fa-right-from-bracket" style={{ marginInlineEnd: 6 }} />
            {loggingOut
              ? settingsText('מתנתק…', 'جارٍ الخروج…', 'Signing out…')
              : settingsText('התנתקות', 'تسجيل الخروج', 'Sign out')}
          </button>
        </div>
        <div className="settings-save-hint">
          {settingsText(
            'התנתקות מסיימת את החיבור למשרד ומחזירה למסך ההתחברות.',
            'تسجيل الخروج ينهي الاتصال بالمكتب ويعيدك إلى شاشة الدخول.',
            'Signing out ends the connection to the office and returns you to the sign-in screen.',
          )}
        </div>
      </Section>
    </Modal>
  );
}

/** Source's `<div class="settings-section-card">` wrapper. Always open in
 *  this React port — the original drawer collapsed sections; we leave them
 *  expanded for simplicity (Stage 5 polish if it matters). */
function Section({
  title,
  icon,
  pillClass,
  children,
}: {
  title: string;
  icon: string;
  pillClass: string;
  children: React.ReactNode;
}) {
  return (
    <div className="settings-section-card open" data-settings-section={pillClass}>
      <div className="settings-section-head">
        <span className={'settings-icon-pill ' + pillClass}>
          <i className={'fas ' + icon} />
        </span>
        <span className="settings-section-title">{title}</span>
      </div>
      <div className="settings-section-body">{children}</div>
    </div>
  );
}

/**
 * Change-password section. Lets the signed-in office replace its password from
 * inside the app (Better Auth requires the current password to confirm). Used
 * to retire the temporary password every office is bootstrapped with.
 */
function ChangePasswordSection({
  settingsText,
}: {
  settingsText: (he: string, ar: string, en: string) => string;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNext, setShowNext] = useState(false);
  const eyeBtn: React.CSSProperties = {
    position: 'absolute',
    top: '50%',
    right: 10,
    transform: 'translateY(-50%)',
    display: 'grid',
    placeItems: 'center',
    background: 'none',
    border: 0,
    padding: 6,
    margin: 0,
    cursor: 'pointer',
    color: 'var(--muted)',
    fontSize: 14,
    lineHeight: 1,
  };

  const submit = async () => {
    setMsg(null);
    if (next.length < 8) {
      setMsg({
        ok: false,
        text: settingsText(
          'הסיסמה החדשה חייבת להכיל לפחות 8 תווים.',
          'يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل.',
          'The new password must contain at least 8 characters.',
        ),
      });
      return;
    }
    setBusy(true);
    try {
      const res = await changePassword({
        currentPassword: current,
        newPassword: next,
        revokeOtherSessions: false,
      });
      if (res.error) {
        setMsg({
          ok: false,
          text:
            res.error.message ||
            settingsText(
              'שינוי הסיסמה נכשל. ודא שהסיסמה הנוכחית נכונה.',
              'فشل تغيير كلمة المرور. تأكد من صحة كلمة المرور الحالية.',
              'Changing the password failed. Make sure the current password is correct.',
            ),
        });
      } else {
        setMsg({
          ok: true,
          text: settingsText('הסיסמה עודכנה בהצלחה.', 'تم تحديث كلمة المرور بنجاح.', 'The password was updated successfully.'),
        });
        setCurrent('');
        setNext('');
      }
    } catch {
      setMsg({
        ok: false,
        text: settingsText('שינוי הסיסמה נכשל.', 'فشل تغيير كلمة المرور.', 'Changing the password failed.'),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title={settingsText('שינוי סיסמה', 'تغيير كلمة المرور', 'Change password')}
      icon="fa-key"
      pillClass="password"
    >
      <div className="settings-field clean-office-field">
        <label htmlFor="cur-pass">
          {settingsText('סיסמה נוכחית', 'كلمة المرور الحالية', 'Current password')}
        </label>
        <div style={{ position: 'relative' }}>
          <input
            id="cur-pass"
            className="clean-office-input"
            type={showCurrent ? 'text' : 'password'}
            dir="ltr"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            style={{ paddingInlineEnd: 40 }}
          />
          <button
            type="button"
            onClick={() => setShowCurrent((v) => !v)}
            aria-label={
              showCurrent
                ? settingsText('הסתר סיסמה', 'إخفاء كلمة المرور', 'Hide password')
                : settingsText('הצג סיסמה', 'إظهار كلمة المرور', 'Show password')
            }
            style={eyeBtn}
          >
            <i className={showCurrent ? 'fas fa-eye-slash' : 'fas fa-eye'} />
          </button>
        </div>
      </div>
      <div className="settings-field clean-office-field">
        <label htmlFor="new-pass">
          {settingsText('סיסמה חדשה', 'كلمة المرور الجديدة', 'New password')}
        </label>
        <div style={{ position: 'relative' }}>
          <input
            id="new-pass"
            className="clean-office-input"
            type={showNext ? 'text' : 'password'}
            dir="ltr"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            style={{ paddingInlineEnd: 40 }}
          />
          <button
            type="button"
            onClick={() => setShowNext((v) => !v)}
            aria-label={
              showNext
                ? settingsText('הסתר סיסמה', 'إخفاء كلمة المرور', 'Hide password')
                : settingsText('הצג סיסמה', 'إظهار كلمة المرور', 'Show password')
            }
            style={eyeBtn}
          >
            <i className={showNext ? 'fas fa-eye-slash' : 'fas fa-eye'} />
          </button>
        </div>
      </div>
      {msg && (
        <div
          className="settings-save-hint"
          style={{ color: msg.ok ? '#047857' : '#be123c', fontWeight: 700 }}
        >
          {msg.text}
        </div>
      )}
      <div className="settings-actions">
        <button type="button" className="mini-btn" onClick={submit} disabled={busy}>
          {busy
            ? settingsText('שומר…', 'جارٍ الحفظ…', 'Saving…')
            : settingsText('עדכן סיסמה', 'تحديث كلمة المرور', 'Update password')}
        </button>
      </div>
    </Section>
  );
}
