import React, { useState, useEffect, useCallback, useRef } from 'react';
import { StyleSheet, View, Text, TextInput, TouchableOpacity, SafeAreaView, Platform, ActivityIndicator, PanResponder } from 'react-native';
import { GiftedChat, Bubble } from 'react-native-gifted-chat';
import { io } from 'socket.io-client';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as ImagePicker from 'expo-image-picker';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioRecorder } from 'expo-audio';
import { mediaDevices, RTCPeerConnection, RTCIceCandidate, RTCSessionDescription, RTCView } from './webrtc';

const SOCKET_URL = 'https://random-talkkkkkkkkkkkkkkkkkkkkkk.onrender.com';
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const TRANSFER_CHUNK_SIZE = 48 * 1024;
const EMOJIS = ['😀', '😂', '🥰', '😍', '😭', '😎', '🤔', '👍', '❤️', '🎉'];


export default function App() {
  const [username, setUsername] = useState('');
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  // Chat States: 'login' | 'searching' | 'chatting'
  const [chatState, setChatState] = useState('login'); 
  const [partner, setPartner] = useState('');
  const [roomId, setRoomId] = useState('');
  const [messages, setMessages] = useState([]);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [showEmojis, setShowEmojis] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isFollowing, setIsFollowing] = useState(false);
  const [locationEnabled, setLocationEnabled] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const connectionTonePlayer = useAudioPlayer(require('./assets/ricky_knock_knock.mp3'));
  const socketRef = useRef(null);
  const peerConnectionRef = useRef(null);
  const incomingFilesRef = useRef({});
  const pendingCandidatesRef = useRef([]);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [inCall, setInCall] = useState(false);
  const [text, setText] = useState('');
  const usernameRef = useRef('');

  const playConnectionTone = async () => {
    try {
      if (connectionTonePlayer.isLoaded) {
        await connectionTonePlayer.seekTo(0);
      }
      connectionTonePlayer.play();
    } catch (error) {
      console.warn('Unable to play connection sound:', error);
    }
  };

  const getCallMedia = () => Platform.OS === 'web'
    ? globalThis.navigator.mediaDevices.getUserMedia({ audio: true, video: true })
    : mediaDevices.getUserMedia({ audio: true, video: true });

  const configurePeerConnection = (callRoomId, stream) => {
    const PeerConnection = Platform.OS === 'web' ? globalThis.RTCPeerConnection : RTCPeerConnection;
    const peerConnection = new PeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    peerConnectionRef.current = peerConnection;
    stream.getTracks().forEach((track) => peerConnection.addTrack(track, stream));
    peerConnection.ontrack = (event) => setRemoteStream(event.streams[0]);
    peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        socketRef.current?.emit('ice-candidate', {
          roomId: callRoomId,
          candidate: event.candidate,
        });
      }
    };
    peerConnection.onconnectionstatechange = () => {
      if (['failed', 'closed'].includes(peerConnection.connectionState)) {
        stream.getTracks().forEach((track) => track.stop());
        setLocalStream(null);
        setRemoteStream(null);
        setInCall(false);
      }
    };
    return peerConnection;
  };

  const addPendingCandidates = async (peerConnection) => {
    const candidates = pendingCandidatesRef.current;
    pendingCandidatesRef.current = [];
    const IceCandidate = Platform.OS === 'web' ? globalThis.RTCIceCandidate : RTCIceCandidate;
    for (const candidate of candidates) {
      await peerConnection.addIceCandidate(new IceCandidate(candidate));
    }
  };

  const startVideoCall = async () => {
    try {
      if (!socketRef.current || !roomId) return;
      const stream = await getCallMedia();
      setLocalStream(stream);
      const peerConnection = configurePeerConnection(roomId, stream);
      const offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);
      socketRef.current.emit('offer', { roomId, offer });
      setInCall(true);
    } catch (error) {
      console.error('Unable to start video call:', error);
      alert('Camera or microphone permission is required to start a call.');
    }
  };

  const endVideoCall = () => {
    peerConnectionRef.current?.close();
    peerConnectionRef.current = null;
    pendingCandidatesRef.current = [];
    localStream?.getTracks().forEach((track) => track.stop());
    setLocalStream(null);
    setRemoteStream(null);
    setInCall(false);
  };
  const endVideoCallRef = useRef(endVideoCall);
  endVideoCallRef.current = endVideoCall;

  // Initialize Socket once when user logs in
  useEffect(() => {
    if (!inCall) return;
    if (Platform.OS === 'web') {
      const localVideo = globalThis.document?.getElementById('local-call-video');
      const remoteVideo = globalThis.document?.getElementById('remote-call-video');
      if (localVideo && localStream) localVideo.srcObject = localStream;
      if (remoteVideo && remoteStream) remoteVideo.srcObject = remoteStream;
    }
  }, [inCall, localStream, remoteStream]);
  
  useEffect(() => {
    socketRef.current = io(SOCKET_URL, {
      transports: ['polling', 'websocket']
    });


    socketRef.current.on('connect', () => {
      console.log('Connected to server');
      if (usernameRef.current) {
        socketRef.current.emit('find_random_partner', usernameRef.current);
      }
    });

    socketRef.current.on('offer', async (data) => {
      try {
        const stream = await getCallMedia();
        setLocalStream(stream);
        const peerConnection = configurePeerConnection(data.roomId, stream);
        const SessionDescription = Platform.OS === 'web' ? globalThis.RTCSessionDescription : RTCSessionDescription;
        await peerConnection.setRemoteDescription(new SessionDescription(data.offer));
        await addPendingCandidates(peerConnection);
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);
        socketRef.current.emit('answer', { roomId: data.roomId, answer });
        setInCall(true);
      } catch (error) {
        console.error('Unable to answer video call:', error);
        alert('Camera or microphone permission is required to join the call.');
      }
    });

    socketRef.current.on('answer', async (data) => {
      try {
        const peerConnection = peerConnectionRef.current;
        if (!peerConnection) return;
        const SessionDescription = Platform.OS === 'web' ? globalThis.RTCSessionDescription : RTCSessionDescription;
        await peerConnection.setRemoteDescription(new SessionDescription(data.answer));
        await addPendingCandidates(peerConnection);
      } catch (error) {
        console.error('Unable to connect video call:', error);
      }
    });

    socketRef.current.on('ice-candidate', async (data) => {
      try {
        const peerConnection = peerConnectionRef.current;
        if (!peerConnection?.remoteDescription) {
          pendingCandidatesRef.current.push(data.candidate);
          return;
        }
        const IceCandidate = Platform.OS === 'web' ? globalThis.RTCIceCandidate : RTCIceCandidate;
        await peerConnection.addIceCandidate(new IceCandidate(data.candidate));
      } catch (error) {
        console.error('Unable to add call candidate:', error);
      }
    });

    // Match found event
    socketRef.current.on('match_found', (data) => {
      console.log('Matched with:', data.partner);
      playConnectionTone();
      setPartner(data.partner);
      setRoomId(data.roomId);
      setIsFollowing(false);
      setMessages([{
        _id: `welcome-${Date.now()}`,
        text: `Welcome, ${usernameRef.current}! Say hello to ${data.partner}.`,
        createdAt: new Date(),
        system: true,
      }]);
      setChatState('chatting');
    });

    // Waiting event
    socketRef.current.on('waiting', (msg) => {
      setChatState('searching');
    });

    // Listen for incoming messages
    socketRef.current.on('receive_message', (data) => {
      const formattedMessage = {
        _id: Math.random().toString(),
        text: data.text,
        createdAt: new Date(),
        user: {
          _id: data.sender,
          name: data.sender,
        },
      };
      setMessages((previousMessages) => GiftedChat.append(previousMessages, formattedMessage));
    });

    socketRef.current.on('file_transfer_start', (data) => {
      incomingFilesRef.current[data.fileId] = { ...data, chunks: [] };
    });

    socketRef.current.on('file_transfer_chunk', (data) => {
      const transfer = incomingFilesRef.current[data.fileId];
      if (transfer) transfer.chunks[data.index] = data.base64;
    });

    socketRef.current.on('file_transfer_end', (data) => {
      const transfer = incomingFilesRef.current[data.fileId];
      if (!transfer) return;
      delete incomingFilesRef.current[data.fileId];
      const fileMessage = {
        _id: data.fileId,
        createdAt: new Date(),
        text: `Shared file: ${transfer.name}`,
        fileName: transfer.name,
        fileMimeType: transfer.mimeType,
        fileData: transfer.chunks.join(''),
        user: { _id: transfer.sender, name: transfer.sender },
      };
      setMessages((previousMessages) => GiftedChat.append(previousMessages, [fileMessage]));
    });

    // Partner left event
    socketRef.current.on('partner_disconnected', () => {
      endVideoCallRef.current();
      alert('Your partner has disconnected!');
      setChatState('searching');
      setPartner('');
      setRoomId('');
      findNewPartner();
    });

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
    };
  }, []);

  // Request server for a random partner
  const findNewPartner = () => {
    incomingFilesRef.current = {};
    setChatState('searching');
    setPartner('');
    setRoomId('');
    setMessages([]);
    if (socketRef.current) {
      socketRef.current.emit('find_random_partner', username);
    }
  };

  const handleLogin = () => {
    if (username.trim() === '') {
      alert('Please enter a username!');
      return;
    }
    usernameRef.current = username.trim();
    setIsLoggedIn(true);
    requestLocationPermission();
    requestNotificationPermission();
    findNewPartner();
  };

  const requestLocationPermission = async () => {
    try {
      if (Platform.OS === 'web') {
        if (!globalThis.navigator?.geolocation) {
          alert('Location is not supported by this browser.');
          return;
        }
        globalThis.navigator.geolocation.getCurrentPosition(
          () => setLocationEnabled(true),
          () => alert('Location permission was not enabled.'),
          { enableHighAccuracy: true, timeout: 10000 }
        );
        return;
      }
      const Location = require('expo-location');
      const result = await Location.requestForegroundPermissionsAsync();
      setLocationEnabled(result.granted);
    } catch (error) {
      console.warn('Location permission unavailable:', error);
    }
  };

  const requestNotificationPermission = async () => {
    try {
      if (Platform.OS === 'web') {
        if (!('Notification' in globalThis)) {
          alert('Notifications are not supported by this browser.');
          return;
        }
        const result = await globalThis.Notification.requestPermission();
        setNotificationsEnabled(result === 'granted');
        return;
      }
      const Notifications = require('expo-notifications');
      const result = await Notifications.requestPermissionsAsync();
      setNotificationsEnabled(result.granted);
    } catch (error) {
      console.warn('Notification permission unavailable:', error);
    }
  };

  const handleSocialLogin = (provider) => {
    alert(`${provider} login requires a provider client ID. Add the provider credentials before publishing.`);
  };

  const handleNext = () => {
    endVideoCall();
    if (socketRef.current) {
      socketRef.current.emit('leave_chat');
    }
    findNewPartner();
  };

  const sendText = useCallback((messageText) => {
    const trimmedText = messageText.trim();
    if (!trimmedText || !socketRef.current) return;

    const message = {
      _id: Date.now().toString(),
      text: trimmedText,
      createdAt: new Date(),
      user: { _id: username, name: username },
    };
    socketRef.current.emit('send_message', {
      sender: username,
      receiver: partner,
      text: trimmedText,
      roomId,
    });
    setMessages((previousMessages) => GiftedChat.append(previousMessages, [message]));
    setText('');
  }, [username, partner, roomId]);

  const sendFile = async ({ name, mimeType, uri, base64: providedBase64, size }) => {
    if (!socketRef.current || !roomId) return;
    if (size > MAX_FILE_SIZE) {
      alert('Choose a file smaller than 25 MB.');
      return;
    }

    let base64 = providedBase64;
    if (!base64 && Platform.OS === 'web') {
      const blob = await (await fetch(uri)).blob();
      base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } else if (!base64) {
      base64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
    }

    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    const actualSize = Math.floor(base64.length * 3 / 4) - padding;
    if (actualSize > MAX_FILE_SIZE) {
      alert('Choose a file smaller than 25 MB.');
      return;
    }

    const fileId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    socketRef.current.emit('file_transfer_start', {
      roomId,
      fileId,
      sender: username,
      name,
      mimeType,
      size: actualSize,
    });
    for (let index = 0; index * TRANSFER_CHUNK_SIZE < base64.length; index += 1) {
      const start = index * TRANSFER_CHUNK_SIZE;
      socketRef.current.emit('file_transfer_chunk', {
        roomId,
        fileId,
        index,
        base64: base64.slice(start, start + TRANSFER_CHUNK_SIZE),
      });
    }
    socketRef.current.emit('file_transfer_end', { roomId, fileId });

    const fileMessage = {
      _id: fileId,
      createdAt: new Date(),
      text: `Shared file: ${name}`,
      fileName: name,
      fileMimeType: mimeType,
      fileData: base64,
      user: { _id: username, name: username },
    };
    setMessages((previousMessages) => GiftedChat.append(previousMessages, [fileMessage]));
  };

  const pickFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        base64: Platform.OS === 'web',
      });
      if (result.canceled || !socketRef.current) return;

      const file = result.assets[0];
      await sendFile({
        name: file.name,
        mimeType: file.mimeType || 'application/octet-stream',
        uri: file.uri,
        base64: file.base64,
        size: file.size,
      });
    } catch (error) {
      console.error('Unable to share file:', error);
      alert('The file could not be shared.');
    }
  };

  const pickMedia = async (useCamera = false) => {
    try {
      const permission = useCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        alert(useCamera ? 'Camera permission is required.' : 'Gallery permission is required.');
        return;
      }
      const result = useCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1, base64: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 1, base64: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      await sendFile({
        name: asset.fileName || `shared-${Date.now()}.${asset.type === 'video' ? 'mp4' : 'jpg'}`,
        mimeType: asset.mimeType || (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'),
        uri: asset.uri,
        base64: asset.base64,
        size: asset.fileSize,
      });
    } catch (error) {
      console.error('Unable to share media:', error);
      alert('The media could not be shared.');
    }
  };

  const toggleVoiceRecording = async () => {
    try {
      if (isRecording) {
        await audioRecorder.stop();
        setIsRecording(false);
        await setAudioModeAsync({ allowsRecording: false });
        if (audioRecorder.uri) {
          await sendFile({
            name: `voice-${Date.now()}.m4a`,
            mimeType: 'audio/mp4',
            uri: audioRecorder.uri,
          });
        }
        return;
      }

      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        alert('Microphone permission is required to record a voice message.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setIsRecording(true);
    } catch (error) {
      console.error('Unable to record voice message:', error);
      setIsRecording(false);
      alert('The voice message could not be recorded.');
    }
  };

  const openSharedFile = async (message) => {
    try {
      if (Platform.OS === 'web') {
        const link = globalThis.document.createElement('a');
        link.href = `data:${message.fileMimeType};base64,${message.fileData}`;
        link.download = message.fileName;
        link.click();
        return;
      }

      const safeFileName = message.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const fileUri = `${FileSystem.cacheDirectory}${safeFileName}`;
      await FileSystem.writeAsStringAsync(fileUri, message.fileData, {
        encoding: FileSystem.EncodingType.Base64,
      });
      await Sharing.shareAsync(fileUri);
    } catch (error) {
      console.error('Unable to open shared file:', error);
      alert('The file could not be opened.');
    }
  };

  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;
  const swipeResponder = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) =>
      Math.abs(gesture.dx) > 24 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
    onPanResponderRelease: (_, gesture) => {
      if (Math.abs(gesture.dx) > 90) handleNextRef.current();
    },
  })).current;

  const renderBubble = (props) => {
    return (
      <Bubble
        {...props}
        wrapperStyle={{
          right: { backgroundColor: '#dcf8c6' },
          left: { backgroundColor: '#ffffff' },
        }}
        textStyle={{
          right: { color: '#000' },
          left: { color: '#000' },
        }}
      />
    );
  };

  // --- VIEW 1: Login ---
  if (chatState === 'login') {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.card}>
          <Text style={styles.logo}>LiveChat</Text>
          <Text style={styles.subtitle}>Connect and chat with strangers instantly!</Text>
          <TextInput
            style={styles.input}
            placeholder="Your Username"
            placeholderTextColor="#888"
            value={username}
            onChangeText={setUsername}
          />
          <TouchableOpacity style={styles.button} onPress={handleLogin}>
            <Text style={styles.buttonText}>Find Partner</Text>
          </TouchableOpacity>
          <View style={styles.socialRow}>
            <TouchableOpacity style={styles.googleButton} onPress={() => handleSocialLogin('Google')}>
              <Text style={styles.socialButtonText}>Continue with Google</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.facebookButton} onPress={() => handleSocialLogin('Facebook')}>
              <Text style={[styles.socialButtonText, styles.facebookButtonText]}>Continue with Facebook</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  // --- VIEW 2: Searching Screen ---
  if (chatState === 'searching') {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.card}>
          <ActivityIndicator size="large" color="#075e54" style={{ marginBottom: 20 }} />
          <Text style={styles.waitingTitle}>Searching for a Partner...</Text>
          <Text style={styles.subtitle}>Please wait, matching you with a stranger.</Text>
        </View>
      </SafeAreaView>
    );
  }

  // --- VIEW 3: Chat Screen ---

  return (
   <SafeAreaView style={styles.chatContainer}>
     <View style={styles.header}>
       <View style={styles.headerIdentity}>
         <Text style={styles.headerText}>LiveChat</Text>
         <Text style={styles.headerSubtitle} numberOfLines={1}>
           {partner ? `Chatting with ${partner}` : `Logged in as ${username}`}
         </Text>
       </View>
       <View style={styles.headerActions}>
         <TouchableOpacity accessibilityLabel="Share a file" style={styles.iconButton} onPress={pickFile}>
           <Text style={styles.plusText}>+</Text>
         </TouchableOpacity>
         <TouchableOpacity accessibilityLabel="Start video call" style={styles.actionButton} onPress={startVideoCall}>
             <Text style={styles.actionButtonText}>Video</Text>
         </TouchableOpacity>
         <TouchableOpacity accessibilityLabel="Skip to the next partner" style={styles.skipButton} onPress={handleNext}>
           <Text style={styles.skipButtonText}>Skip</Text>
         </TouchableOpacity>
       </View>
     </View>
     <View style={styles.profileBar}>
       <View style={styles.profileAvatar}><Text style={styles.profileAvatarText}>{partner?.charAt(0)?.toUpperCase() || '?'}</Text></View>
       <View style={styles.profileDetails}>
         <Text style={styles.profileName}>{partner || 'Matching...'}</Text>
         <Text style={styles.profileMeta}>{locationEnabled ? 'Location enabled' : 'Location off'} · {notificationsEnabled ? 'Notifications on' : 'Notifications off'}</Text>
       </View>
       {partner ? (
         <TouchableOpacity style={[styles.followButton, isFollowing && styles.followingButton]} onPress={() => setIsFollowing((following) => !following)}>
           <Text style={[styles.followButtonText, isFollowing && styles.followingButtonText]}>{isFollowing ? 'Following' : 'Follow'}</Text>
         </TouchableOpacity>
       ) : null}
     </View>
     <View style={styles.giftedChatWrapper} {...swipeResponder.panHandlers}>

  {inCall && (
      <View style={styles.callPanel}>
        <View style={styles.callVideos}>
          <View style={styles.callTile}>
            {Platform.OS === 'web' ? (
              <video id="local-call-video" autoPlay muted playsInline style={styles.webVideo} />
            ) : localStream ? (
              <RTCView streamURL={localStream.toURL()} mirror style={styles.nativeVideo} />
            ) : null}
            <Text style={styles.callLabel}>You</Text>
          </View>
          <View style={styles.callTile}>
            {Platform.OS === 'web' ? (
              <video id="remote-call-video" autoPlay playsInline style={styles.webVideo} />
            ) : remoteStream ? (
              <RTCView streamURL={remoteStream.toURL()} style={styles.nativeVideo} />
            ) : <Text style={styles.callConnecting}>Connecting...</Text>}
            <Text style={styles.callLabel}>{partner || 'Partner'}</Text>
          </View>
        </View>
        <TouchableOpacity accessibilityLabel="End video call" style={styles.endCallButton} onPress={endVideoCall}>
          <Text style={styles.endCallText}>End call</Text>
        </TouchableOpacity>
    </View>
  )}

  <GiftedChat
    messages={messages}
    user={{
      _id: username,
      name: username,
    }}
    renderBubble={renderBubble}
    renderInputToolbar={() => null}
    renderCustomView={({ currentMessage }) => currentMessage.fileData ? (
      <TouchableOpacity style={styles.fileAttachment} onPress={() => openSharedFile(currentMessage)}>
        <Text style={styles.fileAttachmentName} numberOfLines={1}>{currentMessage.fileName}</Text>
        <Text style={styles.fileAttachmentHint}>Tap to open or download</Text>
      </TouchableOpacity>
    ) : null}
  />

  {showEmojis && (
    <View style={styles.emojiTray}>
      {EMOJIS.map((emoji) => (
        <TouchableOpacity
          key={emoji}
          accessibilityLabel={`Insert ${emoji}`}
          style={styles.emojiButton}
          onPress={() => setText((currentText) => `${currentText}${emoji}`)}
        >
          <Text style={styles.emojiText}>{emoji}</Text>
        </TouchableOpacity>
      ))}
    </View>
  )}

  <View style={styles.composer}>
    <View style={styles.composerActions}>
      <TouchableOpacity accessibilityLabel="Choose gallery media" style={styles.composerButton} onPress={() => pickMedia(false)}>
        <Text style={styles.composerActionText}>▧</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityLabel="Take a photo" style={styles.composerButton} onPress={() => pickMedia(true)}>
        <Text style={styles.composerActionText}>◉</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityLabel="Insert emoji" style={styles.composerButton} onPress={() => setShowEmojis((visible) => !visible)}>
        <Text style={styles.composerActionText}>☺</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityLabel={isRecording ? 'Stop voice recording' : 'Record a voice message'} style={[styles.composerButton, isRecording && styles.recordingButton]} onPress={toggleVoiceRecording}>
        <Text style={styles.composerActionText}>{isRecording ? '■' : '●'}</Text>
      </TouchableOpacity>
    </View>
    <TextInput
      style={styles.composerInput}
      value={text}
      onChangeText={setText}
      onSubmitEditing={() => sendText(text)}
      placeholder="Type a message..."
      placeholderTextColor="#8a9693"
      returnKeyType="send"
      submitBehavior="submit"
      accessibilityLabel="Message"
    />
  </View>

</View>

  </SafeAreaView>

 );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#075e54',
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    width: Platform.OS === 'web' ? 400 : '90%',
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 30,
    alignItems: 'center',
    textAlign: 'center',
  },
  logo: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#075e54',
    marginBottom: 5,
  },
  waitingTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 5,
  },
  subtitle: {
    color: '#666',
    marginBottom: 25,
    textAlign: 'center',
  },
  input: {
    width: '100%',
    height: 50,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 8,
    paddingHorizontal: 15,
    fontSize: 16,
    marginBottom: 15,
  },
  button: {
    width: '100%',
    height: 50,
    backgroundColor: '#25d366',
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  socialRow: {
    width: '100%',
    gap: 10,
    marginTop: 12,
  },
  googleButton: {
    height: 46,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#dadce0',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  facebookButton: {
    height: 46,
    borderRadius: 8,
    backgroundColor: '#1877f2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  socialButtonText: {
    color: '#202124',
    fontSize: 15,
    fontWeight: '700',
  },
  facebookButtonText: {
    color: '#fff',
  },

  // Chat layout
  chatContainer: {
    flex: 1,
    backgroundColor: '#ece5dd',
    width: '100%',
    alignSelf: 'stretch',
  },
  header: {
    minHeight: 78,
    backgroundColor: '#075e54',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  headerIdentity: {
    flex: 1,
    minWidth: 0,
  },
  headerText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  headerSubtitle: {
    color: '#b3d4d0',
    fontSize: 12,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  skipButton: {
    height: 40,
    minWidth: 58,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#b3d4d0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  profileBar: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#f7faf9',
    borderBottomWidth: 1,
    borderBottomColor: '#dde7e4',
  },
  profileAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#dcefe8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarText: {
    color: '#075e54',
    fontSize: 18,
    fontWeight: '800',
  },
  profileDetails: {
    flex: 1,
    minWidth: 0,
    marginHorizontal: 10,
  },
  profileName: {
    color: '#20332f',
    fontSize: 15,
    fontWeight: '700',
  },
  profileMeta: {
    color: '#71807c',
    fontSize: 11,
    marginTop: 3,
  },
  followButton: {
    height: 36,
    minWidth: 68,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#075e54',
    alignItems: 'center',
    justifyContent: 'center',
  },
  followButtonText: {
    color: '#075e54',
    fontSize: 13,
    fontWeight: '700',
  },
  followingButton: {
    backgroundColor: '#075e54',
  },
  followingButtonText: {
    color: '#fff',
  },
  iconButton: {
    width: 40,
    height: 40,
    backgroundColor: '#25d366',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusText: {
    color: '#fff',
    fontSize: 28,
    lineHeight: 32,
  },
  actionButton: {
    minWidth: 54,
    height: 40,
    paddingHorizontal: 10,
    backgroundColor: '#25d366',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
  },
  giftedChatWrapper: {
    flex: 1,
    minHeight: 0,
    width: '100%',
  },
  composer: {
    minHeight: 58,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#d8ddda',
    gap: 8,
  },
  composerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  composerButton: {
    width: 34,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerActionText: {
    color: '#246b5c',
    fontSize: 22,
    fontWeight: 'bold',
  },
  recordingButton: {
    backgroundColor: '#fce4e4',
    borderRadius: 20,
  },
  emojiTray: {
    minHeight: 48,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#d8ddda',
  },
  emojiButton: {
    width: 38,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    fontSize: 24,
  },
  composerInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    fontSize: 16,
    color: '#18231f',
  },
  callPanel: {
    backgroundColor: '#1b2421',
    padding: 8,
    gap: 8,
  },
  callVideos: {
    flexDirection: 'row',
    gap: 8,
  },
  callTile: {
    flex: 1,
    aspectRatio: 0.9,
    minWidth: 0,
    overflow: 'hidden',
    backgroundColor: '#303936',
    borderRadius: 8,
    justifyContent: 'center',
  },
  nativeVideo: {
    ...StyleSheet.absoluteFillObject,
  },
  webVideo: {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
  },
  callLabel: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    color: '#fff',
    fontSize: 12,
    backgroundColor: '#0009',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  callConnecting: {
    color: '#fff',
    textAlign: 'center',
  },
  endCallButton: {
    alignSelf: 'center',
    minWidth: 90,
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#c93636',
    borderRadius: 6,
  },
  endCallText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  fileAttachment: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    maxWidth: 240,
  },
  fileAttachmentName: {
    color: '#075e54',
    fontWeight: 'bold',
  },
  fileAttachmentHint: {
    color: '#52605b',
    fontSize: 12,
    marginTop: 3,
  },
});
