// WebRTC is not available in Hatch's Bare process: browser (WebRTC) peers are skipped.
export class RTCPeerConnection { constructor() { throw new Error('WebRTC is not available'); } }
export class RTCSessionDescription {}
export class RTCIceCandidate {}
export default { RTCPeerConnection, RTCSessionDescription, RTCIceCandidate };
