/**
 * Copyright (c) VA360 LABS S.L.
 * SPDX-License-Identifier: LicenseRef-Didacta-Sustainable-Use
 */

import type { DidactaModule, ModuleContext } from '@didacta/core-kernel';
import { manifest } from './manifest.js';

export { manifest };
export {
  LearningService,
  type EnrollmentProgressDetail,
  type LessonType,
  type LessonCompletionSource,
  type ProgressSource,
  type PurchaseAccessRevocation,
  type DripScheduleView,
  type CreateDripScheduleInput,
  type UpdateDripScheduleInput,
  type CourseDripAvailability,
  type CourseSaleChecker,
  type CourseLevelGateChecker,
  type LevelLockInfo,
} from './learning.service.js';
export {
  computeDripAvailability,
  type DripRule,
  type DripUnit,
  type DripAudienceKind,
  type OrderedLesson,
  type LessonAvailability,
} from './drip.js';
export {
  LearningPathsService,
  type CreateLearningPathDto,
  type UpdateLearningPathDto,
  type LearningPathCourseInput,
  type LearningPathCourseAccess,
  type LearningPathEnroller,
} from './learning-paths.service.js';
export {
  ScormService,
  scormContentType,
  type ScormPackageMetadata,
  type ScormAttemptState,
} from './scorm.service.js';
export { parseScormManifest, ScormManifestError } from './scorm-parser.js';
export {
  enrollByAdminSchema,
  enrollByCodeSchema,
  enrollByLinkSchema,
  enrollSelfSchema,
  listInvitationsQuerySchema,
  trackProgressSchema,
  createInvitationSchema,
  type EnrollByAdminDto,
  type EnrollByCodeDto,
  type EnrollByLinkDto,
  type EnrollSelfDto,
  type ListInvitationsQueryDto,
  type TrackProgressDto,
  type CreateInvitationDto,
} from './dto.js';
export {
  LearningError,
  AlreadyEnrolledError,
  CourseNotFreeError,
  EnrollmentNotActiveError,
  EnrollmentNotFoundError,
  InvitationInvalidError,
  CourseNotPublishedError,
  LessonCompletionEvidenceMissingError,
  LessonCompletionNotSelfReportableError,
  LessonLockedError,
  LessonNotInCourseError,
  TrialContentLockedError,
  LevelContentLockedError,
  ScormLessonTypeMismatchError,
  ScormPackageInvalidError,
  ScormPackageNotFoundError,
  LearningPathNotFoundError,
  LearningPathNotPublishedError,
  LearningPathAlreadyEnrolledError,
  LearningPathEnrollmentNotFoundError,
  LearningPathNoCourseError,
} from './errors.js';

export const learningModule: DidactaModule = {
  manifest,
  async onRegister(ctx: ModuleContext) {
    ctx.logger.info('mod.learning: onRegister', { name: manifest.name });
  },
  async onEnable(tenantId: string, ctx: ModuleContext) {
    ctx.logger.info('mod.learning: onEnable', { tenantId });
  },
  async onDisable(tenantId: string, ctx: ModuleContext) {
    ctx.logger.info('mod.learning: onDisable', { tenantId });
  },
  async onUninstall(tenantId: string, ctx: ModuleContext) {
    ctx.logger.info('mod.learning: onUninstall', { tenantId });
  },
};
