import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isUploadableVideoFile, isUploadableAudioFile, partitionUploadableMedia, mediaRejectionNote,
  UPLOADABLE_VIDEO_ACCEPT, UPLOADABLE_AUDIO_ACCEPT, VIDEO_MAX_BYTES, AUDIO_MAX_BYTES,
} from '../../../src/platforms/web/app/src/lib/fileIngest.js'

// non-image-datasets-cannot-be-uploaded — storageRouter's /uploads/sign now also signs one
// video type (video/mp4) and one audio type (audio/mpeg), each capped in bytes (MAX_BYTES
// there). This is the picker-side mirror: it must offer exactly those two, and reject both a
// wrong type and an over-cap file with its own reason, before the sign call ever happens.

function fakeFile(name: string, type: string, size = 1024): File {
  return { name, type, size } as unknown as File
}

test('video/mp4 and audio/mpeg are uploadable by MIME type', () => {
  assert.equal(isUploadableVideoFile(fakeFile('clip.mp4', 'video/mp4')), true)
  assert.equal(isUploadableAudioFile(fakeFile('track.mp3', 'audio/mpeg')), true)
})

test('another video or audio type storage never signs is not uploadable', () => {
  assert.equal(isUploadableVideoFile(fakeFile('clip.webm', 'video/webm')), false)
  assert.equal(isUploadableAudioFile(fakeFile('track.wav', 'audio/wav')), false)
})

test('the accept strings name no wildcard and exactly the one signed type each', () => {
  assert.equal(UPLOADABLE_VIDEO_ACCEPT, 'video/mp4')
  assert.equal(UPLOADABLE_AUDIO_ACCEPT, 'audio/mpeg')
})

test('partitionUploadableMedia keeps a correctly-typed file under the cap', () => {
  const f = fakeFile('clip.mp4', 'video/mp4', 1024)
  const { ok, rejected } = partitionUploadableMedia([f], isUploadableVideoFile, VIDEO_MAX_BYTES)
  assert.deepEqual(ok, [f])
  assert.deepEqual(rejected, [])
})

test('partitionUploadableMedia rejects the wrong type as "wrong type", not a size complaint', () => {
  const f = fakeFile('song.wav', 'audio/wav')
  const { ok, rejected } = partitionUploadableMedia([f], isUploadableAudioFile, AUDIO_MAX_BYTES)
  assert.deepEqual(ok, [])
  assert.deepEqual(rejected, [{ file: f, reason: 'wrong type' }])
})

test('partitionUploadableMedia rejects a correctly-typed file over the cap, named by the cap', () => {
  const f = fakeFile('huge.mp4', 'video/mp4', VIDEO_MAX_BYTES + 1)
  const { ok, rejected } = partitionUploadableMedia([f], isUploadableVideoFile, VIDEO_MAX_BYTES)
  assert.deepEqual(ok, [])
  assert.equal(rejected.length, 1)
  assert.match(rejected[0].reason, /MB cap/)
})

test('mediaRejectionNote names each rejected file with its own reason', () => {
  const wrongType = fakeFile('song.wav', 'audio/wav')
  const tooBig = fakeFile('huge.mp3', 'audio/mpeg', AUDIO_MAX_BYTES + 1)
  const { rejected } = partitionUploadableMedia([wrongType, tooBig], isUploadableAudioFile, AUDIO_MAX_BYTES)
  const note = mediaRejectionNote(rejected)
  assert.match(note ?? '', /2 files/)
  assert.match(note ?? '', /song\.wav \(wrong type\)/)
  assert.match(note ?? '', /huge\.mp3.*MB cap/)
})

test('mediaRejectionNote says nothing when nothing was rejected', () => {
  assert.equal(mediaRejectionNote([]), null)
})
