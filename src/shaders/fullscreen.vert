// One triangle covering the whole screen; vUv goes 0..1 over the visible part.
in vec3 position;
out vec2 vUv;

void main() {
	vUv = position.xy * 0.5 + 0.5;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
