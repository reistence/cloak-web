// Pass 1 of the mask, in video space at half resolution: 1 where the pixel
// has the cloth's color, 0 elsewhere.
//
// The test runs in HSV: hue says which color, saturation and value say whether
// that hue means anything. Greys and deep shadows have a hue too, but it's
// noise, so they are gated out.
//
// uKey = (hue, range, min saturation, min value), all 0..1; a saturation
//        gate above 1 keys nothing (nothing picked yet)

precision highp float;

uniform sampler2D uVideo;
uniform vec4 uKey;

in vec2 vUv;
out vec4 fragColor;

const float HUE_FADE = 0.012; // soft hue edge, ≈ 4°: near hues (skin) stay out
const float GATE_FADE = 0.05;

vec3 rgb2hsv(vec3 c) {
	vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
	vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
	vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
	float d = q.x - min(q.w, q.y);
	float e = 1.0e-10;
	return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

void main() {
	vec3 hsv = rgb2hsv(texture(uVideo, vUv).rgb);

	// hue is a circle: red sits at both 0 and 1
	float d = abs(hsv.x - uKey.x);
	d = min(d, 1.0 - d);

	float hue = 1.0 - smoothstep(uKey.y, uKey.y + HUE_FADE, d);
	float sat = smoothstep(uKey.z - GATE_FADE, uKey.z + GATE_FADE, hsv.y);
	float val = smoothstep(uKey.w - GATE_FADE, uKey.w + GATE_FADE, hsv.z);

	fragColor = vec4(vec3(hue * sat * val), 1.0);
}
