// Final pass, on screen: the video, with the clean plate showing through
// wherever the mask is on.
//
// uView    0 = clean: the plate replaces the cloth
//          1 = ghost: the plate seen through moving glass, with a rim of light
//          2 = mask: the mask itself, white over the dimmed video
// uCover   how much of the video stays visible in x and y after the "cover" crop
// uMirror  1 for the front camera (shown like a mirror), 0 for a back one
// uHasBg   0 until a plate is captured: the video shows through unchanged
// uGain    per-channel gain that brings the plate to today's light (gain.frag)
// uMatch   1 to apply it

precision highp float;

uniform sampler2D uVideo;
uniform sampler2D uBg;
uniform sampler2D uMask;
uniform sampler2D uGain;
uniform float uMatch;
uniform float uHasBg;
uniform float uView;
uniform float uMirror;
uniform float uTime;
uniform vec2 uCover;
uniform vec2 uMaskTexel;

in vec2 vUv;
out vec4 fragColor;

float hash(vec2 p) {
	return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
		mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
		u.y
	);
}

vec3 plate(vec2 uv) {
	if (uHasBg < 0.5) return texture(uVideo, uv).rgb;
	vec3 gain = uMatch > 0.5 ? texture(uGain, uv).rgb : vec3(1.0);
	return texture(uBg, uv).rgb * gain;
}

float mask(vec2 uv) {
	return texture(uMask, uv).r;
}

void main() {
	vec2 uv = 0.5 + (vUv - 0.5) * uCover;
	if (uMirror > 0.5) uv.x = 1.0 - uv.x;

	vec3 cam = texture(uVideo, uv).rgb;
	float m = mask(uv);
	vec3 col = cam;

	if (uView < 0.5) {
		if (uHasBg > 0.5) col = mix(cam, plate(uv), m);
	} else if (uView < 1.5) {
		// mask gradient: points across the cloth's edge, zero inside and out
		vec2 dx = vec2(uMaskTexel.x * 3.0, 0.0);
		vec2 dy = vec2(0.0, uMaskTexel.y * 3.0);
		vec2 g = vec2(mask(uv + dx) - mask(uv - dx), mask(uv + dy) - mask(uv - dy));

		float t = uTime * 0.35;
		vec2 wobble = vec2(noise(uv * 7.0 + t), noise(uv * 7.0 - t + 13.7)) - 0.5;
		vec2 offset = (g * 0.035 + wobble * 0.014) * m;

		// a little chromatic split, like light through a thick lens
		vec3 bent = vec3(
			plate(uv + offset * 1.2).r,
			plate(uv + offset).g,
			plate(uv + offset * 0.8).b
		);
		float rim = clamp(length(g) * 2.5, 0.0, 1.0);
		float shimmer = 0.6 + 0.4 * sin(uTime * 5.0 + noise(uv * 18.0) * 12.0);
		col = mix(cam, bent, m) + rim * shimmer * vec3(0.22, 0.27, 0.32);
	} else {
		col = mix(cam * 0.3, vec3(1.0), m);
	}

	fragColor = vec4(col, 1.0);
}
