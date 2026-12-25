import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { EncodingType, readAsStringAsync } from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { ApiError } from '@/api/errors';

// A meal photo is used twice: its contents go to the server once, to be read by the AI (the
// server does not keep them), and the file stays on this phone so the diary can show it
// (see lib/mealPhotos.ts).

const MAX_SIDE = 1280; // enough for the AI to recognise food; keeps the request small

export interface MealPhotoFile {
  /** Where the shrunk photo is on this device. */
  uri: string;
  /** The same photo as Base64 JPEG data, for sending to the AI. */
  base64: string;
}

/** Shrinks a photo to at most MAX_SIDE on its longer side and saves it as a JPEG. */
export async function prepareMealPhoto(photo: { uri: string; width: number; height: number }): Promise<MealPhotoFile> {
  const context = ImageManipulator.manipulate(photo.uri);
  if (Math.max(photo.width, photo.height) > MAX_SIDE) {
    context.resize(photo.width >= photo.height ? { width: MAX_SIDE } : { height: MAX_SIDE });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.8, format: SaveFormat.JPEG, base64: true });
  if (!saved.base64) throw new ApiError(0, 'PHOTO_FAILED', "That photo couldn't be read. Please try another one.");
  return { uri: saved.uri, base64: saved.base64 };
}

/** Lets the user take or choose a photo. Returns it shrunk, or null if cancelled. */
export async function pickMealPhoto(source: 'camera' | 'library'): Promise<MealPhotoFile | null> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      throw new ApiError(0, 'CAMERA_DENIED', 'Allow camera access in Settings to log a meal from a photo.');
    }
  }

  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets[0]) return null;
  return prepareMealPhoto(result.assets[0]);
}

/** A picture on this device as Base64, for posting it to the community. */
export const photoAsBase64 = (uri: string) => fileAsBase64(uri, "That photo couldn't be read. Please try another one.");

/** Any file on this device as Base64. */
export async function fileAsBase64(uri: string, failed = "That couldn't be read. Please try again."): Promise<string> {
  if (uri.startsWith('data:')) return uri.slice(uri.indexOf(',') + 1);
  if (Platform.OS !== 'web') return readAsStringAsync(uri, { encoding: EncodingType.Base64 });
  // In a browser the file is a blob address, which only the page itself can read.
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new ApiError(0, 'FILE_FAILED', failed));
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]+,/, ''));
    reader.readAsDataURL(blob);
  });
}
