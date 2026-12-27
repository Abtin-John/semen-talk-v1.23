import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { ToastProvider } from './contexts/ToastContext';
import { AuthProvider } from './contexts/AuthContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { CallProvider } from './contexts/CallContext';
import { SwipeBackProvider } from './contexts/SwipeBackContext';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SplashScreen } from './components/SplashScreen';
import { InstallGuidePage } from './pages/InstallGuidePage';
import { AuthPage } from './pages/AuthPage';
import { AppShell } from './layouts/AppShell';
import { ChatsPage } from './pages/app/ChatsPage';
import { PartyPage } from './pages/app/PartyPage';
import { ContactsPage } from './pages/app/ContactsPage';
import { SettingsPage } from './pages/app/SettingsPage';
import { ProfilePage } from './pages/app/ProfilePage';
import { AdminPage } from './pages/app/AdminPage';

export default function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <ToastProvider>
          <AuthProvider>
            <NotificationProvider>
              <CallProvider>
                <BrowserRouter>
                  <SplashScreen />
                  <SwipeBackProvider>
                    <Routes>
                      <Route path="/" element={<AuthPage mode="login" />} />
                      <Route path="/test" element={<AppShell />}>
                        <Route index element={<Navigate to="/test/chats" replace />} />
                        <Route path="chats" element={<ChatsPage />} />
                        <Route path="party" element={<PartyPage />} />
                        <Route path="contacts" element={<ContactsPage />} />
                        <Route path="settings" element={<SettingsPage />} />
                        <Route path="profile" element={<ProfilePage />} />
                        <Route path="admin" element={<AdminPage />} />
                      </Route>
                      <Route path="/install" element={<InstallGuidePage />} />
                      <Route path="/login" element={<AuthPage mode="login" />} />
                      <Route path="/register" element={<AuthPage mode="register" />} />

                      <Route path="/app" element={<AppShell />}>
                        <Route index element={<Navigate to="/app/chats" replace />} />
                        <Route path="chats" element={<ChatsPage />} />
                        <Route path="party" element={<PartyPage />} />
                        <Route path="contacts" element={<ContactsPage />} />
                        <Route path="settings" element={<SettingsPage />} />
                        <Route path="profile" element={<ProfilePage />} />
                        <Route path="admin" element={<AdminPage />} />
                      </Route>

                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                    <OfflineIndicator />
                  </SwipeBackProvider>
                </BrowserRouter>
              </CallProvider>
            </NotificationProvider>
          </AuthProvider>
        </ToastProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}
