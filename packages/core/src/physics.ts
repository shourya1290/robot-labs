import { Pose2D, clamp, wrapAngle } from "./math";
import { SeededRng } from "./rng";

export interface RobotPhysicalParams {
  wheelbaseM: number;
  wheelRadiusM: number;
  maxRpm: number;
  /** First-order motor response time constant tau (s). Larger = more inertia lag. */
  motorTimeConstantS: number;
  /** Max wheel torque (N*m) capping peak wheel acceleration. */
  maxTorqueNm: number;
  /** Robot mass (kg) affecting inertial acceleration and centrifugal slip. */
  massKg: number;
  /** Lateral tire grip coefficient mu (0.3..1.5). Higher = less corner slip. */
  gripCoeff: number;
  /** Enable lateral centripetal slip on aggressive high-speed corners. */
  enableSlip: boolean;
  /** Optional odometry linear/angular noise std fraction. */
  odometryNoise: number;
}

export const DEFAULT_ROBOT_PARAMS: RobotPhysicalParams = {
  wheelbaseM: 0.14,
  wheelRadiusM: 0.022,
  maxRpm: 620,
  motorTimeConstantS: 0.065,
  maxTorqueNm: 0.22,
  massKg: 0.42,
  gripCoeff: 0.92,
  enableSlip: true,
  odometryNoise: 0.0,
};

export interface RobotPhysicsState {
  pose: Pose2D;
  odomPose: Pose2D;
  vxBody: number;
  vySlip: number;
  omega: number;
  leftWheelSpeedMps: number;
  rightWheelSpeedMps: number;
  leftWheelAngleRad: number;
  rightWheelAngleRad: number;
  slipping: boolean;
  distanceM: number;
}

export function createInitialPhysicsState(start: Pose2D): RobotPhysicsState {
  return {
    pose: { ...start },
    odomPose: { ...start },
    vxBody: 0,
    vySlip: 0,
    omega: 0,
    leftWheelSpeedMps: 0,
    rightWheelSpeedMps: 0,
    leftWheelAngleRad: 0,
    rightWheelAngleRad: 0,
    slipping: false,
    distanceM: 0,
  };
}

export function maxWheelLinearSpeed(params: RobotPhysicalParams): number {
  return (params.maxRpm / 60) * 2 * Math.PI * params.wheelRadiusM;
}

/**
 * Steps differential-drive robot dynamics with DC motor first-order lag,
 * torque/mass acceleration ceiling, and lateral tire slip when centripetal demand exceeds grip.
 */
export function stepDifferentialPhysics(
  state: RobotPhysicsState,
  leftCmdNorm: number,
  rightCmdNorm: number,
  params: RobotPhysicalParams,
  dt: number,
  rng?: SeededRng
): RobotPhysicsState {
  const vMax = maxWheelLinearSpeed(params);
  const targetL = clamp(leftCmdNorm, -1, 1) * vMax;
  const targetR = clamp(rightCmdNorm, -1, 1) * vMax;

  const tau = Math.max(0.005, params.motorTimeConstantS);
  const alpha = 1 - Math.exp(-dt / tau);
  // Torque-limited max acceleration per wheel: F_max = torque / r, a_max = F_max / (mass/2)
  const maxAccel = (params.maxTorqueNm / Math.max(0.005, params.wheelRadiusM)) / Math.max(0.1, params.massKg * 0.5);
  const maxDv = maxAccel * dt;

  const rawDvL = (targetL - state.leftWheelSpeedMps) * alpha;
  const rawDvR = (targetR - state.rightWheelSpeedMps) * alpha;
  const vL = state.leftWheelSpeedMps + clamp(rawDvL, -maxDv, maxDv);
  const vR = state.rightWheelSpeedMps + clamp(rawDvR, -maxDv, maxDv);

  const vxBody = 0.5 * (vL + vR);
  const omega = (vR - vL) / Math.max(0.02, params.wheelbaseM);

  // Centripetal lateral slip check: a_lat = |v * w| vs grip * g
  let vySlip = state.vySlip * Math.exp(-dt / 0.08);
  let slipping = false;
  if (params.enableSlip) {
    const aLat = Math.abs(vxBody * omega);
    const maxLat = params.gripCoeff * 9.81;
    if (aLat > maxLat) {
      slipping = true;
      const excess = (aLat - maxLat) * Math.sign(vxBody * omega);
      // Tire slides outward in body frame (+y is left, negative omega turns right -> outward is +y)
      vySlip = clamp(vySlip - excess * dt * 0.65, -1.5, 1.5);
    }
  } else {
    vySlip = 0;
  }

  const midYaw = state.pose.yaw + 0.5 * omega * dt;
  const c = Math.cos(midYaw);
  const s = Math.sin(midYaw);
  const dx = (vxBody * c - vySlip * s) * dt;
  const dy = (vxBody * s + vySlip * c) * dt;
  const nextYaw = wrapAngle(state.pose.yaw + omega * dt);

  // Odometry update (noisy if configured)
  const noiseScale = params.odometryNoise;
  const measV =
    noiseScale > 0 && rng ? vxBody * (1 + rng.nextGaussian(0, noiseScale)) : vxBody;
  const measW =
    noiseScale > 0 && rng ? omega * (1 + rng.nextGaussian(0, noiseScale * 1.4)) : omega;
  const odomMid = state.odomPose.yaw + 0.5 * measW * dt;
  const odomPose: Pose2D = {
    x: state.odomPose.x + measV * Math.cos(odomMid) * dt,
    y: state.odomPose.y + measV * Math.sin(odomMid) * dt,
    yaw: wrapAngle(state.odomPose.yaw + measW * dt),
  };

  return {
    pose: {
      x: state.pose.x + dx,
      y: state.pose.y + dy,
      yaw: nextYaw,
    },
    odomPose,
    vxBody,
    vySlip,
    omega,
    leftWheelSpeedMps: vL,
    rightWheelSpeedMps: vR,
    leftWheelAngleRad: wrapAngle(state.leftWheelAngleRad + (vL / params.wheelRadiusM) * dt),
    rightWheelAngleRad: wrapAngle(state.rightWheelAngleRad + (vR / params.wheelRadiusM) * dt),
    slipping,
    distanceM: state.distanceM + Math.hypot(dx, dy),
  };
}
