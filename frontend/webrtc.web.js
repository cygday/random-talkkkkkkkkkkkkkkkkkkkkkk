export const mediaDevices = {
  getUserMedia: (...constraints) => globalThis.navigator.mediaDevices.getUserMedia(...constraints),
};

export const RTCPeerConnection = null;
export const RTCIceCandidate = null;
export const RTCSessionDescription = null;
export const RTCView = () => null;