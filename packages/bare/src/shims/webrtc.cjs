// No WebRTC in Hatch's Bare process (browser peers are out of scope).
class RTCPeerConnection { constructor() { throw new Error('WebRTC is not available in Hatch workers'); } }
class RTCSessionDescription {}
class RTCIceCandidate {}
module.exports = { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate, default: { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate } };
