import { Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import PolicyAcceptance from '../models/PolicyAcceptance';
import PolicyVersion from '../models/PolicyVersion';
import VoiceConsent from '../models/VoiceConsent';
import User from '../models/User';

const DEFAULT_POLICY_VERSION = process.env.CURRENT_POLICY_VERSION || '1.0.0';

const DEFAULT_POLICIES = [
  { policyId: 'terms', title: 'Terms & Conditions' },
  { policyId: 'privacy', title: 'Privacy Policy' },
  { policyId: 'cookies', title: 'Cookie Policy' },
  { policyId: 'ai-usage', title: 'AI Usage Policy' },
  { policyId: 'voice-cloning', title: 'Voice Cloning & Consent Policy' },
  { policyId: 'aup', title: 'Acceptable Use Policy' },
  { policyId: 'community', title: 'Community Guidelines' },
  { policyId: 'dmca', title: 'Copyright & DMCA Policy' },
];

function stampNow() {
  const now = new Date();
  return {
    acceptedAt: now,
    dateAccepted: now.toISOString().slice(0, 10),
    timeAccepted: now.toTimeString().slice(0, 8),
  };
}

export const savePolicyAcceptance = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ status: 'error', message: 'Authentication required.' });
      return;
    }

    const {
      policiesAccepted = true,
      acceptedPolicyIds = DEFAULT_POLICIES.map((p) => p.policyId),
      appVersion = '1.0.0',
      policyVersion = DEFAULT_POLICY_VERSION,
    } = req.body || {};

    if (!policiesAccepted) {
      res.status(400).json({ status: 'error', message: 'Policies must be accepted.' });
      return;
    }

    const stamps = stampNow();
    const record = await PolicyAcceptance.create({
      userId: req.user._id,
      policiesAccepted: true,
      acceptedPolicyIds,
      policyVersion,
      appVersion,
      ...stamps,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });

    await User.findByIdAndUpdate(req.user._id, {
      policiesAccepted: true,
      policyVersionAccepted: policyVersion,
      policiesAcceptedAt: stamps.acceptedAt,
    });

    res.status(201).json({
      status: 'success',
      message: 'Policy acceptance saved.',
      data: {
        id: record._id,
        userId: req.user._id,
        policyVersion,
        appVersion,
        acceptedAt: stamps.acceptedAt,
        dateAccepted: stamps.dateAccepted,
        timeAccepted: stamps.timeAccepted,
      },
    });
  } catch (error: any) {
    console.error('savePolicyAcceptance:', error);
    res.status(500).json({ status: 'error', message: error.message || 'Failed to save acceptance.' });
  }
};

export const getAcceptanceHistory = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ status: 'error', message: 'Authentication required.' });
      return;
    }

    const history = await PolicyAcceptance.find({ userId: req.user._id })
      .sort({ acceptedAt: -1 })
      .lean();

    res.status(200).json({ status: 'success', data: { history } });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Failed to load history.' });
  }
};

export const getAcceptanceStatus = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ status: 'error', message: 'Authentication required.' });
      return;
    }

    const latestForced = await PolicyVersion.findOne({ published: true, forceAccept: true })
      .sort({ publishedAt: -1 })
      .lean();

    const currentVersion =
      latestForced?.version ||
      process.env.CURRENT_POLICY_VERSION ||
      DEFAULT_POLICY_VERSION;

    const userVersion = (req.user as any).policyVersionAccepted as string | undefined;
    const mustAccept = !userVersion || userVersion !== currentVersion;

    res.status(200).json({
      status: 'success',
      data: { mustAccept, currentVersion, userVersion },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Failed to check status.' });
  }
};

export const getLatestPolicies = async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const policies = await PolicyVersion.aggregate([
      { $match: { published: true } },
      { $sort: { publishedAt: -1 } },
      {
        $group: {
          _id: '$policyId',
          doc: { $first: '$$ROOT' },
        },
      },
      { $replaceRoot: { newRoot: '$doc' } },
    ]);

    if (!policies.length) {
      res.status(200).json({
        status: 'success',
        data: {
          policies: DEFAULT_POLICIES.map((p) => ({
            ...p,
            version: DEFAULT_POLICY_VERSION,
            publishedAt: new Date().toISOString(),
            forceAccept: false,
          })),
        },
      });
      return;
    }

    res.status(200).json({ status: 'success', data: { policies } });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Failed to load policies.' });
  }
};

export const getPolicyById = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { policyId } = req.params;
    const policy = await PolicyVersion.findOne({ policyId, published: true })
      .sort({ publishedAt: -1 })
      .lean();

    if (!policy) {
      const fallback = DEFAULT_POLICIES.find((p) => p.policyId === policyId);
      if (!fallback) {
        res.status(404).json({ status: 'error', message: 'Policy not found.' });
        return;
      }
      res.status(200).json({
        status: 'success',
        data: {
          policy: {
            ...fallback,
            version: DEFAULT_POLICY_VERSION,
            content: '',
            publishedAt: new Date().toISOString(),
            forceAccept: false,
          },
        },
      });
      return;
    }

    res.status(200).json({ status: 'success', data: { policy } });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Failed to load policy.' });
  }
};

export const saveVoiceConsent = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ status: 'error', message: 'Authentication required.' });
      return;
    }

    const {
      accepted = false,
      enabled = false,
      withdrawn = false,
      appVersion = '1.0.0',
      policyVersion = DEFAULT_POLICY_VERSION,
    } = req.body || {};

    const now = new Date();
    let record = await VoiceConsent.findOne({ userId: req.user._id });

    if (!record) {
      record = new VoiceConsent({
        userId: req.user._id,
        history: [],
      });
    }

    if (accepted) {
      record.accepted = true;
      record.withdrawn = false;
      record.acceptedAt = now;
      record.history.push({ action: 'accept', at: now, appVersion, policyVersion });
    }

    if (withdrawn || (record.accepted && accepted === false)) {
      record.accepted = false;
      record.enabled = false;
      record.withdrawn = true;
      record.withdrawnAt = now;
      record.history.push({ action: 'withdraw', at: now, appVersion, policyVersion });
    } else if (typeof enabled === 'boolean') {
      record.enabled = !!enabled && record.accepted;
      record.history.push({
        action: enabled ? 'enable' : 'disable',
        at: now,
        appVersion,
        policyVersion,
      });
    }

    record.policyVersion = policyVersion;
    record.appVersion = appVersion;
    await record.save();

    res.status(200).json({
      status: 'success',
      message: 'Voice consent saved.',
      data: {
        accepted: record.accepted,
        enabled: record.enabled,
        withdrawn: record.withdrawn,
        acceptedAt: record.acceptedAt,
        policyVersion: record.policyVersion,
        appVersion: record.appVersion,
      },
    });
  } catch (error: any) {
    console.error('saveVoiceConsent:', error);
    res.status(500).json({ status: 'error', message: error.message || 'Failed to save consent.' });
  }
};

export const getVoiceConsent = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ status: 'error', message: 'Authentication required.' });
      return;
    }

    const record = await VoiceConsent.findOne({ userId: req.user._id }).lean();
    res.status(200).json({
      status: 'success',
      data: {
        accepted: !!record?.accepted,
        enabled: !!record?.enabled,
        record: record || null,
      },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Failed to load consent.' });
  }
};

export const deleteVoiceData = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ status: 'error', message: 'Authentication required.' });
      return;
    }

    const now = new Date();
    await VoiceConsent.findOneAndUpdate(
      { userId: req.user._id },
      {
        $set: { enabled: false },
        $push: { history: { action: 'delete_data', at: now } },
      },
      { upsert: true },
    );

    await User.findByIdAndUpdate(req.user._id, { customVoiceModelPath: null });

    res.status(200).json({
      status: 'success',
      message: 'Voice data deletion requested. Local profiles should also be cleared on device.',
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Failed to delete voice data.' });
  }
};

// ── Admin ────────────────────────────────────────────────

export const adminListPolicies = async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const policies = await PolicyVersion.find().sort({ policyId: 1, publishedAt: -1 }).lean();
    res.status(200).json({ status: 'success', data: { policies } });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Failed to list policies.' });
  }
};

export const adminUpsertPolicy = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      policyId,
      title,
      content,
      version,
      forceAccept = false,
      publish = false,
    } = req.body || {};

    if (!policyId || !title || !content || !version) {
      res.status(400).json({
        status: 'error',
        message: 'policyId, title, content, and version are required.',
      });
      return;
    }

    const doc = await PolicyVersion.findOneAndUpdate(
      { policyId, version },
      {
        title,
        content,
        forceAccept,
        published: !!publish,
        publishedAt: publish ? new Date() : undefined,
        createdBy: req.user?._id,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    if (publish) {
      process.env.CURRENT_POLICY_VERSION = version;
    }

    res.status(200).json({
      status: 'success',
      message: publish ? 'Policy published.' : 'Policy draft saved.',
      data: { policy: doc },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Failed to save policy.' });
  }
};

export const adminPublishPolicy = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { policyId } = req.params;
    const { version, forceAccept = true } = req.body || {};

    if (!version) {
      res.status(400).json({ status: 'error', message: 'version is required.' });
      return;
    }

    const doc = await PolicyVersion.findOneAndUpdate(
      { policyId, version },
      {
        published: true,
        forceAccept: !!forceAccept,
        publishedAt: new Date(),
      },
      { new: true },
    );

    if (!doc) {
      res.status(404).json({ status: 'error', message: 'Policy version not found. Create it first.' });
      return;
    }

    process.env.CURRENT_POLICY_VERSION = version;

    if (forceAccept) {
      // Mark all users as needing re-acceptance by clearing accepted version mismatch
      // (checked via policyVersionAccepted !== currentVersion)
    }

    res.status(200).json({
      status: 'success',
      message: 'Policy published. Users may be required to re-accept.',
      data: { policy: doc },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Failed to publish.' });
  }
};

export const adminAcceptanceStats = async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [totalUsers, acceptedUsers, acceptanceCount, voiceConsentCount, voiceEnabledCount] =
      await Promise.all([
        User.countDocuments(),
        User.countDocuments({ policiesAccepted: true }),
        PolicyAcceptance.countDocuments(),
        VoiceConsent.countDocuments({ accepted: true }),
        VoiceConsent.countDocuments({ enabled: true }),
      ]);

    const byVersion = await PolicyAcceptance.aggregate([
      { $group: { _id: '$policyVersion', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);

    res.status(200).json({
      status: 'success',
      data: {
        stats: {
          totalUsers,
          acceptedUsers,
          acceptanceRate: totalUsers ? acceptedUsers / totalUsers : 0,
          acceptanceCount,
          voiceConsentCount,
          voiceEnabledCount,
          byVersion,
          currentPolicyVersion: process.env.CURRENT_POLICY_VERSION || DEFAULT_POLICY_VERSION,
        },
      },
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: error.message || 'Failed to load stats.' });
  }
};
