import {describe, expect, it, vi} from 'vitest';
import {VisionModelService} from './visionModelService';

describe('VisionModelService', () => {
  it('disposes FaceLandmarker when switching to HandLandmarker and vice versa', async () => {
    const handClose = vi.fn();
    const faceClose = vi.fn();
    const handInstance = {close: handClose, setOptions: vi.fn(), detectForVideo: vi.fn()};
    const faceInstance = {close: faceClose, setOptions: vi.fn(), detectForVideo: vi.fn()};

    const service = new VisionModelService({
      loadFileset: vi.fn().mockResolvedValue({wasmLoaderPath: '', wasmBinaryPath: ''}),
      createHandLandmarker: vi.fn().mockResolvedValue(handInstance as never),
      createFaceLandmarker: vi.fn().mockResolvedValue(faceInstance as never),
    });

    await service.acquireHandLandmarker(2);
    expect(faceClose).not.toHaveBeenCalled();

    await service.acquireFaceLandmarker();
    expect(handClose).toHaveBeenCalledTimes(1);

    await service.acquireHandLandmarker(1);
    expect(faceClose).toHaveBeenCalledTimes(1);

    service.disposeAll();
    expect(handClose).toHaveBeenCalledTimes(2);
  });

  it('reports error state if all hand model attempts fail', async () => {
    const statuses: string[] = [];
    const service = new VisionModelService({
      loadFileset: vi.fn().mockResolvedValue({wasmLoaderPath: '', wasmBinaryPath: ''}),
      createHandLandmarker: vi.fn().mockRejectedValue(new Error('Network down')),
    });

    await expect(
      service.acquireHandLandmarker(1, (s) => statuses.push(s.status)),
    ).rejects.toThrow('Network down');
    expect(statuses).toEqual(['loading', 'error']);
  });
});
