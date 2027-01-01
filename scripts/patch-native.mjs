// Runs after npm install. The Background Runner plugin ships its JS engine as a local .aar,
// which newer Android Gradle Plugin versions refuse inside a library module. We compile the
// plugin against it and let the app module package it instead (see android/app/build.gradle).
import fs from 'node:fs';

const f = 'node_modules/@capacitor/background-runner/android/build.gradle';
if (fs.existsSync(f)) {
  const s = fs.readFileSync(f, 'utf8');
  const from = "implementation files('src/main/libs/android-js-engine-release.aar')";
  const to = "compileOnly files('src/main/libs/android-js-engine-release.aar')";
  if (s.includes(from)) {
    fs.writeFileSync(f, s.replace(from, to));
    console.log('patched background-runner: JS engine is packaged by the app');
  }
}
