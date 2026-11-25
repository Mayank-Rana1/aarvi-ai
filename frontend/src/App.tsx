import { useState } from "react";
import { ChatView } from "./components/ChatView";
import { DesktopSidebar } from "./components/DesktopSidebar";
import { DetailsPanel } from "./components/DetailsPanel";
import { PhotoViewerModal } from "./components/PhotoViewerModal";
import { ProfileModal } from "./components/ProfileModal";
import { VideoCallOverlay } from "./components/VideoCallOverlay";
import { VoiceCallOverlay } from "./components/VoiceCallOverlay";
import { useAarviSession } from "./hooks/useAarviSession";

export function App() {
  const {
    messages,
    callMode,
    callStatus,
    isTyping,
    orbState,
    isMuted,
    isSimliReady,
    callSeconds,
    autoGreet,
    setAutoGreet,
    voices,
    languages,
    selectedVoiceId,
    selectedLanguage,
    selectVoice,
    selectLanguage,
    userProfile,
    updateUserProfile,
    videoRef,
    audioRef,
    sendTextMessage,
    startVoiceCall,
    startVideoCall,
    endCall,
    toggleMute,
    clearChat,
  } = useAarviSession();

  const [showDetails, setShowDetails] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<{
    src: string;
    alt: string;
  } | null>(null);

  const lastMessage = messages[messages.length - 1];

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-black text-[#F5F5F5]">
      {/* Desktop Left Column (300px): Messages + Single Thread + Bottom Your Profile Bar */}
      <DesktopSidebar
        lastMessage={lastMessage}
        isTyping={isTyping}
        userProfile={userProfile}
        onEditProfile={() => setShowProfileModal(true)}
        onViewUserPhoto={() =>
          userProfile.photoUrl &&
          setLightboxPhoto({
            src: userProfile.photoUrl,
            alt: userProfile.name || "You",
          })
        }
      />

      {/* Main Column: Active Chat */}
      <div className="min-w-0 flex-1">
        <ChatView
          messages={messages}
          isTyping={isTyping}
          showDetails={showDetails}
          onToggleDetails={() => setShowDetails((prev) => !prev)}
          onSendText={sendTextMessage}
          onStartVoiceCall={startVoiceCall}
          onStartVideoCall={startVideoCall}
        />
      </div>

      {/* Right Details Column (Desktop) or Slide-Over (Mobile) */}
      {showDetails && (
        <DetailsPanel
          voices={voices}
          languages={languages}
          selectedVoiceId={selectedVoiceId}
          selectedLanguage={selectedLanguage}
          autoGreet={autoGreet}
          userProfile={userProfile}
          onSelectVoice={selectVoice}
          onSelectLanguage={selectLanguage}
          onToggleAutoGreet={() => setAutoGreet((prev) => !prev)}
          onViewAarviPhoto={() =>
            setLightboxPhoto({ src: "/avatar.jpg", alt: "Aarvi" })
          }
          onEditUserProfile={() => setShowProfileModal(true)}
          onViewUserPhoto={() =>
            userProfile.photoUrl &&
            setLightboxPhoto({
              src: userProfile.photoUrl,
              alt: userProfile.name || "You",
            })
          }
          onClearChat={clearChat}
          onClose={() => setShowDetails(false)}
        />
      )}

      {/* Full-Screen Profile Photo Viewer */}
      {lightboxPhoto && (
        <PhotoViewerModal
          src={lightboxPhoto.src}
          alt={lightboxPhoto.alt}
          onClose={() => setLightboxPhoto(null)}
        />
      )}

      {/* Personal Profile Edit Modal */}
      {showProfileModal && (
        <ProfileModal
          userProfile={userProfile}
          onUpdateUserProfile={updateUserProfile}
          onClose={() => setShowProfileModal(false)}
        />
      )}

      {/* Voice Call Overlay */}
      {callMode === "voice" && (
        <VoiceCallOverlay
          orbState={orbState}
          callStatus={callStatus}
          callSeconds={callSeconds}
          isMuted={isMuted}
          onToggleMute={toggleMute}
          onSwitchToVideo={startVideoCall}
          onEndCall={endCall}
        />
      )}

      {/* Simli Video Call Overlay */}
      {callMode === "video" && (
        <VideoCallOverlay
          videoRef={videoRef}
          audioRef={audioRef}
          isSimliReady={isSimliReady}
          callStatus={callStatus}
          callSeconds={callSeconds}
          isMuted={isMuted}
          onToggleMute={toggleMute}
          onSwitchToVoice={startVoiceCall}
          onEndCall={endCall}
        />
      )}
    </div>
  );
}

export default App;
