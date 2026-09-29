import React, { useState, useEffect, useCallback, useRef } from 'react';
import { StyleSheet, View, Text, TextInput, TouchableOpacity, SafeAreaView, Platform, ActivityIndicator, PanResponder } from 'react-native';
import { GiftedChat, Bubble } from 'react-native-gifted-chat';
import { io } from 'socket.io-client';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';




const SOCKET_URL = 'https://random-talkkkkkkkkkkkkkkkkkkkkkk.onrender.com';


export default function App() {
  const [username, setUsername] = useState('');
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  // Chat States: 'login' | 'searching' | 'chatting'
  const [chatState, setChatState] = useState('login'); 
  const [partner, setPartner] = useState('');
  const [roomId, setRoomId] = useState('');
  const [messages, setMessages] = useState([]);
  const [localStream, setLocalStream] = useState(null);
  const socketRef = useRef(null);

  const localVideoRef = useRef(null);
const remoteVideoRef = useRef(null);
const peerConnectionRef = useRef(null);

const [inCall, setInCall] = useState(false);
const [text, setText] = useState('');




	const startVideoCall = async () => {
  try {
    setInCall(true);



    const stream =
  await navigator.mediaDevices.getUserMedia({
    video: true,
    audio: true,
  });


setLocalStream(stream);

if (localVideoRef.current) {
  localVideoRef.current.srcObject = stream;
}


localVideoRef.current.srcObject = stream;


    const pc = new RTCPeerConnection({
      iceServers: [
        {
          urls: "stun:stun.l.google.com:19302",
        },
      ],
    });

    peerConnectionRef.current = pc;

stream.getTracks().forEach((track) => {
  pc.addTrack(track, stream);
});
    pc.ontrack = (event) => {
      remoteVideoRef.current.srcObject = event.streams[0];
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socketRef.current.emit("ice-candidate", {
          roomId,
          candidate: event.candidate,
        });
      }
    };

    const offer = await pc.createOffer();

    await pc.setLocalDescription(offer);

    socketRef.current.emit("offer", {
      roomId,
      offer,
    });

    setInCall(true);

  } catch (err) {
    console.error(err);
    alert("Camera permission denied");
  }
};





  // Initialize Socket once when user logs in
  useEffect(() => {
    if (
    inCall &&
    localVideoRef.current &&
    localStream
  ) {
    localVideoRef.current.srcObject =
      localStream;
  }
}, [inCall, localStream]);
  
  useEffect(() => {
  if (!isLoggedIn) return;


    socketRef.current = io(SOCKET_URL, {
	    transports: ['websocket', 'polling']
    });


    socketRef.current.on('connect', () => {
      console.log('Connected to server');
      findNewPartner();
    });
    
    socketRef.current.on("offer", async (data) => {
  try {
    const localStream =
      await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }

    const pc = new RTCPeerConnection({
      iceServers: [
        {
          urls: "stun:stun.l.google.com:19302",
        },
      ],
    });

    peerConnectionRef.current = pc;

    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });

    pc.ontrack = (event) => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject =
          event.streams[0];
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socketRef.current.emit(
          "ice-candidate",
          {
            roomId: data.roomId,
            candidate: event.candidate,
          }
        );
      }
    };

    await pc.setRemoteDescription(
      new RTCSessionDescription(
        data.offer
      )
    );

    const answer =
      await pc.createAnswer();

    await pc.setLocalDescription(
      answer
    );

    socketRef.current.emit("answer", {
      roomId: data.roomId,
      answer,
    });

    setInCall(true);

  } catch (err) {
    console.error(err);
  }
});

 


socketRef.current.on("answer", async (data) => {
  try {
    if (peerConnectionRef.current) {
      await peerConnectionRef.current
        .setRemoteDescription(
          new RTCSessionDescription(
            data.answer
          )
        );
    }
  } catch (err) {
    console.error(err);
  }
});


socketRef.current.on(
  "ice-candidate",
  async (data) => {
    try {
      if (peerConnectionRef.current) {
        await peerConnectionRef.current
          .addIceCandidate(
            new RTCIceCandidate(
              data.candidate
            )
          );
      }
    } catch (err) {
      console.error(err);
    }
  }
);

    // Match found event
    socketRef.current.on('match_found', (data) => {
      console.log('Matched with:', data.partner);
      setPartner(data.partner);
      setRoomId(data.roomId);
      setMessages([]); // Clear chat history for the new match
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

        socketRef.current.on('receive_file', (data) => {
          const fileMessage = {
            _id: Math.random().toString(),
            createdAt: new Date(),
            text: `Shared file: ${data.name}`,
            fileName: data.name,
            fileMimeType: data.mimeType,
            fileData: data.base64,
            user: { _id: data.sender, name: data.sender },
          };
          setMessages((previousMessages) => GiftedChat.append(previousMessages, fileMessage));
        });

    // Partner left event
    socketRef.current.on('partner_disconnected', () => {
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
  }, [isLoggedIn]);

  // Request server for a random partner
  const findNewPartner = () => {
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
    setIsLoggedIn(true);
  };

  const handleNext = () => {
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

  const pickFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        base64: Platform.OS === 'web',
      });
      if (result.canceled || !socketRef.current) return;

      const file = result.assets[0];
      if (file.size > 512 * 1024) {
        alert('Please choose a file smaller than 512 KB.');
        return;
      }

      const base64 = file.base64 || await FileSystem.readAsStringAsync(file.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      socketRef.current.emit('send_file', {
        roomId,
        sender: username,
        name: file.name,
        mimeType: file.mimeType || 'application/octet-stream',
        base64,
      });

      const fileMessage = {
        _id: Date.now().toString(),
        createdAt: new Date(),
        text: `Shared file: ${file.name}`,
        fileName: file.name,
        fileMimeType: file.mimeType || 'application/octet-stream',
        fileData: base64,
        user: { _id: username, name: username },
      };
      setMessages((previousMessages) => GiftedChat.append(previousMessages, [fileMessage]));
    } catch (error) {
      console.error('Unable to share file:', error);
      alert('The file could not be shared.');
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
      if (gesture.dx < -90) handleNextRef.current();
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
         <TouchableOpacity accessibilityLabel="Next chat" style={styles.actionButton} onPress={handleNext}>
           <Text style={styles.actionButtonText}>Next</Text>
         </TouchableOpacity>
       </View>
     </View>
     <View style={styles.giftedChatWrapper} {...swipeResponder.panHandlers}>

  {inCall && (
    <View style={{ flexDirection: "row",
      justifyContent: "space-between",
      padding: 10,
      gap: 10, }}>

      <video
        ref={localVideoRef}
        autoPlay
        muted
        playsInline
        style={{
          width: 250,
          height: 180,
          backgroundColor: '#000',
          borderRadius: 10,
        }}
      />

      <video
        ref={remoteVideoRef}
        autoPlay
        playsInline
        style={{
          width: 250,
          height: 180,
          backgroundColor: '#000'
        }}
      />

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

  <View style={styles.composer}>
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
    minHeight: 50,
    paddingHorizontal: 14,
    justifyContent: 'center',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#d8ddda',
  },
  composerInput: {
    minHeight: 46,
    fontSize: 16,
    color: '#18231f',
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
