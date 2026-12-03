/**
 * Momentum — Ambient WebGL atmosphere for the dashboard.
 * Classic script: shares global scope with the other files in /js, loaded in order by index.html.
 */

// ==========================================================================
// 27. LIGHTWEIGHT NATIVE WEBGL ATMOSPHERIC SHADER ENGINE
// ==========================================================================
class AmbientCanvas {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;

    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.gl = this.canvas.getContext("webgl", { alpha: true, powerPreference: "low-power" });
    if (!this.gl) {
      console.warn("WebGL not supported; defaulting to CSS atmosphere.");
      return;
    }

    this.mouse = { x: 0.5, y: 0.5, targetX: 0.5, targetY: 0.5 };
    this.time = 0;
    this.isRunning = false;
    this.animationFrameId = null;
    const appShellEl = document.getElementById("appShell");
    this.hiddenByShell = Boolean(appShellEl && appShellEl.hidden);

    this.init();
  }

  init() {
    const gl = this.gl;

    const vsSource = `
      attribute vec2 a_position;
      varying vec2 v_uv;
      void main() {
        v_uv = (a_position + 1.0) * 0.5;
        gl_Position = vec4(a_position, 0.0, 1.0);
      }
    `;

    const fsSource = `
      precision mediump float;
      uniform float u_is_dark;
      uniform vec3 u_dark_base;
      uniform vec3 u_light_base;
      varying vec2 v_uv;

      void main() {
        vec3 base = mix(u_light_base, u_dark_base, u_is_dark);
        // Subtle radial ambient depth for frosted glass cards (rendered once, zero churn)
        float glowTop = smoothstep(0.95, 0.0, length(v_uv - vec2(0.18, 0.85)));
        float glowBot = smoothstep(0.90, 0.0, length(v_uv - vec2(0.84, 0.16)));
        vec3 darkTint = base + vec3(0.032, 0.052, 0.082) * glowTop + vec3(0.022, 0.040, 0.036) * glowBot;
        vec3 lightTint = mix(base, vec3(0.92, 0.94, 0.98), glowTop * 0.45);
        lightTint = mix(lightTint, vec3(0.93, 0.96, 0.94), glowBot * 0.30);
        gl_FragColor = vec4(mix(lightTint, darkTint, u_is_dark), 1.0);
      }
    `;

    const program = this.createProgram(gl, vsSource, fsSource);
    if (!program) return;
    this.program = program;

    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const positionLocation = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    this.uIsDark = gl.getUniformLocation(program, "u_is_dark");
    this.uDarkBase = gl.getUniformLocation(program, "u_dark_base");
    this.uLightBase = gl.getUniformLocation(program, "u_light_base");

    this.resize();
    window.addEventListener("resize", () => {
      this.resize();
      if (!this.isRunning && !this.hiddenByShell) this.draw();
    });

    window.addEventListener("mousemove", (e) => {
      if (this.hiddenByShell || !this.isRunning) return;
      this.mouse.targetX = e.clientX / window.innerWidth;
      this.mouse.targetY = 1.0 - e.clientY / window.innerHeight;
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.stop();
      } else if (!this.hiddenByShell && !this.reducedMotion) {
        this.start();
      }
    });

    if (this.hiddenByShell) {
      this.stop();
    } else if (this.reducedMotion) {
      this.renderStatic();
    } else {
      this.start();
    }
  }

  createShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn(gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  createProgram(gl, vsSource, fsSource) {
    const vs = this.createShader(gl, gl.VERTEX_SHADER, vsSource);
    const fs = this.createShader(gl, gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return null;

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn(gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    return program;
  }

  resize() {
    if (!this.canvas || !this.gl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.floor(window.innerWidth * dpr);
    const height = Math.floor(window.innerHeight * dpr);

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.gl.viewport(0, 0, width, height);
    }
  }

  start() {
    if (this.hiddenByShell || !this.gl || !this.program) return;
    this.isRunning = true;
    // Backdrop inside the app is a static flat fill matching --bg; render once without a 60fps loop.
    this.renderStatic();
  }

  stop() {
    this.isRunning = false;
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  pauseForHidden() {
    this.hiddenByShell = true;
    this.stop();
  }

  resumeForVisible() {
    this.hiddenByShell = false;
    this.resize();
    if (this.reducedMotion) {
      this.renderStatic();
    } else if (!document.hidden) {
      this.start();
    }
  }

  redrawForTheme() {
    if (!this.gl || !this.program) return;
    this.draw();
  }

  renderStatic() {
    this.time = 1.0;
    this.draw();
  }

  draw() {
    const gl = this.gl;
    if (!gl || !this.program) return;

    gl.useProgram(this.program);

    const isDark = document.documentElement.getAttribute("data-theme") === "dark" ? 1.0 : 0.0;
    gl.uniform1f(this.uIsDark, isDark);
    // Flat neutral canvas matching --bg (#111113 dark / #F7F6F3 light) with zero coloured glow
    gl.uniform3f(this.uDarkBase, 17 / 255, 17 / 255, 19 / 255);
    gl.uniform3f(this.uLightBase, 247 / 255, 246 / 255, 243 / 255);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
