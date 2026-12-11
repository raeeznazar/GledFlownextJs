import { ApiError } from '../common/errors';

import { BusinessErrorCode } from './constants';

/** The singleton row is created at deployment; its absence is a server problem, not a 404. */
export const settingsMissing = (): ApiError =>
  new ApiError(
    500,
    BusinessErrorCode.SettingsMissing,
    'Business settings are not configured for this deployment.',
  );

export const alreadySetup = (): ApiError =>
  new ApiError(409, BusinessErrorCode.AlreadySetup, 'The business has already been set up.');
