developer="$(xcode-select -p)"
frameworks="$developer/Library/Developer/Frameworks"
interop="$developer/Library/Developer/usr/lib"
testing_flags=()
if [[ -d "$frameworks/Testing.framework" ]]; then
  testing_flags=(-Xswiftc -F -Xswiftc "$frameworks" -Xlinker -F -Xlinker "$frameworks" -Xlinker -rpath -Xlinker "$frameworks" -Xlinker -rpath -Xlinker "$interop")
fi
