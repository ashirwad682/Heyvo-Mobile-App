export const getPermissionsAsync = async () => ({ status: 'granted' });
export const requestPermissionsAsync = async () => ({ status: 'granted' });
export const getExpoPushTokenAsync = async () => ({ data: 'ExponentPushToken[mock]' });
export const setNotificationHandler = () => undefined;
export const addNotificationReceivedListener = () => ({ remove: () => undefined });
export const addNotificationResponseReceivedListener = () => ({ remove: () => undefined });
export const getPresentedNotificationsAsync = async () => [];
export const dismissNotificationAsync = async () => undefined;
