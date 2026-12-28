// マイク入力を開き、標本の塊（Float32Array）を受け取る。
// エコー除去・ノイズ抑制・自動音量調整は切って開く（短いパルスが消されないように）。
export type InputHandle = {
  ctx: AudioContext
  stream: MediaStream
  sampleRate: number
  label: string
  /** 実際に適用された設定（ブラウザが報告したもの） */
  settings: MediaTrackSettings
  stop: () => void
}

export const micSupported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/** 入力機器の一覧（名前はマイクの許可のあとでないと空のことがある） */
export async function listInputs(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const all = await navigator.mediaDevices.enumerateDevices()
  return all.filter((d) => d.kind === 'audioinput')
}

export async function openInput(deviceId: string | null, onChunk: (c: Float32Array) => void): Promise<InputHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    },
  })
  const track = stream.getAudioTracks()[0]
  const ctx = new AudioContext({ latencyHint: 'interactive' })
  await ctx.resume()
  const source = ctx.createMediaStreamSource(stream)
  const mute = ctx.createGain()
  mute.gain.value = 0
  mute.connect(ctx.destination)
  let node: AudioNode
  try {
    await ctx.audioWorklet.addModule(import.meta.env.BASE_URL + 'recorder-worklet.js')
    const w = new AudioWorkletNode(ctx, 'recorder-processor', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' })
    w.port.onmessage = (e: MessageEvent<Float32Array>) => onChunk(e.data)
    node = w
  } catch {
    // AudioWorklet が使えないブラウザ向け（古い方式）
    const sp = ctx.createScriptProcessor(2048, 1, 1)
    sp.onaudioprocess = (e) => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)))
    node = sp
  }
  source.connect(node)
  node.connect(mute)
  return {
    ctx,
    stream,
    sampleRate: ctx.sampleRate,
    label: track?.label || '（名前なし）',
    settings: track?.getSettings?.() ?? {},
    stop: () => {
      try {
        source.disconnect()
        node.disconnect()
      } catch {
        /* すでに切れている */
      }
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
    },
  }
}
